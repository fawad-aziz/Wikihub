// M23: load test at NF-07 scale (5,000 pages) against the NF-06 latency
// targets: cached page p95 < 1 s, cold page p95 < 2.5 s, tree load p95 <
// 500 ms. Builds a synthetic 5,000-page wiki, production-builds the web app,
// serves it with `next start` and measures full page responses (each one
// renders the 5,000-node sidebar, so the "tree" number is a steady-state
// page render with the full tree). Run with: pnpm loadtest
import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { serializeOrder, titleToFileName } from "../packages/core/src/index.js";
import { signSession } from "../apps/web/src/lib/auth.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const PAGE_COUNT = 5_000;
const SAMPLED = 25;
const CACHED_ROUNDS = 4;
const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
const TARGETS = { cold: 2_500, cached: 1_000, tree: 500 };

const log: string[] = [];
const failures: string[] = [];

function note(line: string): void {
  log.push(line);
}

function check(ok: boolean, what: string): void {
  note(`  [${ok ? "ok" : "FAIL"}] ${what}`);
  if (!ok) failures.push(what);
}

function git(root: string, ...args: string[]): void {
  const res = spawnSync("git", ["-C", root, ...args], { stdio: "ignore" });
  if (res.status !== 0) throw new Error(`git ${args.join(" ")} failed`);
}

async function fetchWithTimeout(url: string, ms: number, init?: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function waitFor(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetchWithTimeout(url, 3_000);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  throw new Error(`server did not come up at ${url}`);
}

function p95(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.max(0, Math.ceil(0.95 * sorted.length) - 1);
  return sorted[idx] ?? 0;
}

/** Writes a flat 5,000-page wiki (encoded titles, root .order) into a fresh git repo. */
function buildWiki(): string {
  const wiki = mkdtempSync(join(tmpdir(), "wikihub-loadtest-"));
  const config = join(ROOT, "fixtures", "sample-wiki", "wikihub.config.json");
  if (existsSync(config)) copyFileSync(config, join(wiki, "wikihub.config.json"));
  const names: string[] = [];
  for (let i = 1; i <= PAGE_COUNT; i += 1) {
    const title = `Page ${String(i).padStart(4, "0")}`;
    const next = i < PAGE_COUNT ? `Page ${String(i + 1).padStart(4, "0")}` : null;
    const body = [
      `# ${title}`,
      "",
      `Synthetic page ${i} of ${PAGE_COUNT} used by the M23 load test.`,
      "",
      next === null ? "End of the synthetic wiki." : `[${next}](${next})`,
      "",
    ].join("\n");
    const name = titleToFileName(title);
    names.push(name);
    writeFileSync(join(wiki, `${name}.md`), body);
  }
  writeFileSync(join(wiki, "Home.md"), `# Home\n\nLoad-test wiki with ${PAGE_COUNT} pages.\n`);
  names.unshift(titleToFileName("Home"));
  writeFileSync(join(wiki, ".order"), serializeOrder(names));
  git(wiki, "init", "-b", "main");
  git(wiki, "config", "user.name", "LoadTest");
  git(wiki, "config", "user.email", "loadtest@wikihub.local");
  git(wiki, "add", "-A");
  git(wiki, "commit", "-m", "synthetic load wiki");
  return wiki;
}

async function timedFetch(path: string, cookie: string): Promise<{ ms: number; status: number }> {
  const start = process.hrtime.bigint();
  const res = await fetchWithTimeout(`${BASE}${path}`, 30_000, {
    headers: { cookie },
  });
  const ms = Number(process.hrtime.bigint() - start) / 1e6;
  await res.arrayBuffer();
  return { ms, status: res.status };
}

async function main(): Promise<void> {
  note(`== load test (NF-06 at ${PAGE_COUNT.toLocaleString()} pages) ==`);
  const wiki = buildWiki();
  note(`  built synthetic wiki in ${wiki}`);
  try {
    const build = spawnSync("pnpm", ["--filter", "@wikihub/web", "build"], {
      cwd: ROOT,
      shell: true,
      stdio: ["ignore", "pipe", "pipe"],
      encoding: "utf8",
    });
    check(
      build.status === 0,
      `next build succeeds${build.status === 0 ? "" : ": " + String(build.stderr).split("\n").slice(-6).join(" | ")}`,
    );
    if (build.status !== 0) {
      console.error(log.join("\n"));
      process.exit(1);
    }

    const secret = "loadtest-session-secret";
    const server = spawn(
      "pnpm",
      ["--filter", "@wikihub/web", "exec", "next", "start", "-p", String(PORT)],
      {
        shell: true,
        cwd: ROOT,
        env: {
          ...process.env,
          WIKIHUB_REPO: wiki,
          WIKIHUB_SESSION_SECRET: secret,
          HOSTNAME: "127.0.0.1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    try {
      await waitFor(`${BASE}/healthz`, 120_000);
      const cookie = `wikihub_session=${signSession(
        {
          userId: "loadtest",
          name: "Load Test",
          groups: ["g-00000000-0000-0000-0000-000000000001"],
        },
        secret,
      )}`;
      const paths: string[] = [];
      for (let i = 0; i < SAMPLED; i += 1) {
        const n = Math.floor((i * PAGE_COUNT) / SAMPLED) + 1 + 1;
        paths.push(`/wiki/${titleToFileName(`Page ${String(n).padStart(4, "0")}`)}`);
      }
      paths.push("/wiki/Home");

      // Warm the process (store snapshot, JIT) without counting it.
      const warm = await timedFetch("/wiki/Home", cookie);
      check(warm.status === 200, "warm-up Home request returns 200");

      const cold: number[] = [];
      const cached: number[] = [];
      for (let round = 0; round <= CACHED_ROUNDS; round += 1) {
        for (const p of paths) {
          let result: { ms: number; status: number };
          try {
            result = await timedFetch(p, cookie);
          } catch (err) {
            console.error(log.join("\n"));
            throw new Error(`request ${p} (round ${round}) failed: ${String(err)}`);
          }
          const { ms, status } = result;
          if (status !== 200) throw new Error(`unexpected ${status} for ${p}`);
          (round === 0 ? cold : cached).push(ms);
        }
      }

      const coldP95 = p95(cold);
      const cachedP95 = p95(cached);
      // Every response renders the 5,000-node sidebar; steady-state renders
      // are the "tree load" number.
      const treeP95 = cachedP95;
      check(
        coldP95 < TARGETS.cold,
        `cold page p95: ${Math.round(coldP95)} ms (< ${TARGETS.cold} ms)`,
      );
      check(
        cachedP95 < TARGETS.cached,
        `cached page p95: ${Math.round(cachedP95)} ms (< ${TARGETS.cached} ms)`,
      );
      check(
        treeP95 < TARGETS.tree,
        `tree load p95: ${Math.round(treeP95)} ms (< ${TARGETS.tree} ms)`,
      );
    } finally {
      server.kill();
    }
  } finally {
    rmSync(wiki, { recursive: true, force: true });
  }
  console.log(log.join("\n"));
  if (failures.length > 0) {
    console.error(`\nFAIL: ${failures.length} load test check(s) missed`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log("\nPASS: load test meets NF-06.");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
