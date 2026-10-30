// M21: infra-check - validates the container and Azure infrastructure without
// an Azure subscription. Structural checks (Dockerfile, Bicep, workflows,
// runbook), a secret scan over the shipping files, and - when Docker is
// available - a real container smoke: build the image, run it against a
// git-initialized copy of fixtures/sample-wiki, and curl /healthz and a page.
// Run with: pnpm infra-check [--skip-docker]
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { signSession } from "../apps/web/src/lib/auth.js";

const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, "..");
const skipDocker = process.argv.includes("--skip-docker");

const log: string[] = [];
const failures: string[] = [];

function note(line: string): void {
  log.push(line);
}

function check(ok: boolean, what: string): void {
  note(`  [${ok ? "ok" : "FAIL"}] ${what}`);
  if (!ok) failures.push(what);
}

function read(rel: string): string {
  try {
    return readFileSync(join(ROOT, rel), "utf8");
  } catch {
    return "";
  }
}

function dockerAvailable(): boolean {
  const probe = spawnSync("docker", ["version", "--format", "{{.Server.Version}}"], {
    stdio: "ignore",
  });
  return probe.status === 0;
}

function git(root: string, ...args: string[]): void {
  execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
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

// Node fetch can hang forever when the peer accepts the TCP connection and
// drops it before answering (e.g. a Docker port-forward to a server that is
// still starting). Race every probe against an abort so the smoke cannot
// dangle and exit silently.
async function waitFor(url: string, timeoutMs: number): Promise<number | null> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetchWithTimeout(url, 3000);
      if (res.ok) return res.status;
    } catch {
      // not up yet
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return null;
}

function checkDockerfile(): void {
  note("== Dockerfile (multi-stage for apps/web) ==");
  const dockerfile = read("infra/Dockerfile");
  check(dockerfile !== "", "infra/Dockerfile exists");
  const froms = dockerfile.match(/^FROM /gm) ?? [];
  check(froms.length >= 3, `at least three stages (found ${froms.length})`);
  check(
    /output: "standalone"/.test(read("apps/web/next.config.mjs")),
    "next.config uses standalone output",
  );
  check(dockerfile.includes("COPY --from=build"), "final stage copies the build output");
  check(/ENV HOSTNAME=0\.0\.0\.0/.test(dockerfile), "standalone server binds 0.0.0.0");
  check(/^\s*USER \S+/m.test(dockerfile), "final stage runs as a non-root user");
  const ignore = read(".dockerignore");
  check(
    ignore.includes("node_modules") && ignore.includes(".git") && ignore.includes(".next"),
    ".dockerignore keeps the build context small",
  );
}

function checkBicep(): void {
  note("== Bicep (Container Apps, ACR, Key Vault, MI, monitoring) ==");
  const files = [
    "infra/main.bicep",
    "infra/main-dev.bicep",
    "infra/main-prod.bicep",
    "infra/modules/monitoring.bicep",
    "infra/modules/registry.bicep",
    "infra/modules/identity.bicep",
    "infra/modules/containerapp.bicep",
  ];
  for (const file of files) {
    const content = read(file);
    check(content !== "", `${file} exists`);
    if (content !== "") {
      const open = (content.match(/{/g) ?? []).length;
      const close = (content.match(/}/g) ?? []).length;
      check(open === close, `${file} has balanced braces (${open}/${close})`);
    }
  }
  const all = files.map((f) => read(f)).join("\n");
  for (const type of [
    "Microsoft.ContainerRegistry/registries",
    "Microsoft.KeyVault/vaults",
    "Microsoft.OperationalInsights/workspaces",
    "Microsoft.AppPlatform/managedEnvironments",
    "Microsoft.App/containers",
    "Microsoft.Insights/components",
    "Microsoft.ManagedIdentity/userAssignedIdentities",
  ]) {
    check(all.includes(type), `deployed: ${type}`);
  }
  check(
    /minReplicas:\s*0/.test(read("infra/main-dev.bicep")),
    "dev scales to zero (minReplicas 0)",
  );
  check(!/minReplicas:\s*0/.test(read("infra/main-prod.bicep")), "prod keeps at least one replica");
}

function checkWorkflows(): void {
  note("== GitHub Actions (OIDC, what-if, dev deploy, prod approval, smoke) ==");
  const ci = read(".github/workflows/ci.yml");
  check(ci.includes("docker build") || ci.includes("build-push-action"), "PR job builds the image");
  check(ci.includes("what-if"), "PR job runs the Bicep what-if");
  check(ci.includes("azure/login"), "CI uses azure/login");
  const dev = read(".github/workflows/deploy-dev.yml");
  check(
    (dev !== "" && dev.includes("branches: [main]")) || dev.includes("branches:[main]"),
    "deploy-dev runs on push to main",
  );
  check(
    dev.includes("smoke") || dev.includes("healthz"),
    "deploy-dev smoke-tests the deployed URL",
  );
  const prod = read(".github/workflows/deploy-prod.yml");
  check(
    prod !== "" && prod.includes("environment: prod"),
    "deploy-prod requires the prod environment (approval)",
  );
  for (const name of ["ci.yml", "deploy-dev.yml", "deploy-prod.yml"]) {
    const content = read(`.github/workflows/${name}`);
    check(!/client-secret/i.test(content), `${name} has no client secret (OIDC only)`);
    check(!/password:/i.test(content), `${name} has no password input`);
    if (content.includes("azure/login")) {
      check(content.includes("id-token: write"), `${name} grants id-token: write for OIDC`);
    }
  }
  const healthz = read("apps/web/src/app/healthz/route.ts");
  check(healthz !== "", "healthz route exists for the smoke test");
}

function checkRunbook(): void {
  note("== docs/runbook.md ==");
  const runbook = read("docs/runbook.md");
  check(runbook !== "", "runbook exists");
  for (const topic of ["app registration", "GitHub App", "OIDC", "Key Vault", "webhook"]) {
    check(runbook.toLowerCase().includes(topic.toLowerCase()), `runbook covers: ${topic}`);
  }
}

const SECRET_PATTERNS: Array<[RegExp, string]> = [
  [/BEGIN [A-Z ]*PRIVATE KEY/, "a private key block"],
  [/ghp_[A-Za-z0-9]{20,}/, "a GitHub PAT"],
  [/github_pat_[A-Za-z0-9_]{20,}/, "a GitHub fine-grained PAT"],
  [/AKIA[0-9A-Z]{16}/, "an AWS access key id"],
  [/xox[baprs]-[A-Za-z0-9-]{10,}/, "a Slack token"],
];

function checkNoSecrets(): void {
  note("== secret scan ==");
  const targets: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of readDir(dir)) {
      const full = join(dir, entry);
      if (
        entry.endsWith(".yml") ||
        entry.endsWith(".yaml") ||
        entry.endsWith(".bicep") ||
        entry.endsWith(".md")
      ) {
        targets.push(full);
      }
    }
  };
  for (const dir of [join(ROOT, ".github", "workflows"), join(ROOT, "infra")]) {
    walk(dir);
  }
  targets.push(join(ROOT, "infra", "Dockerfile"), join(ROOT, "docs", "runbook.md"));
  let found = 0;
  for (const file of targets) {
    if (!existsSync(file)) continue;
    const content = readFileSync(file, "utf8");
    for (const [pattern, label] of SECRET_PATTERNS) {
      if (pattern.test(content)) {
        found += 1;
        note(`  [FAIL] ${file.replace(ROOT + "\\", "")} contains ${label}`);
        failures.push(`${file}: ${label}`);
      }
    }
    if (file.endsWith(".yml") && /client[_-]secret/i.test(content)) {
      found += 1;
      note(`  [FAIL] ${file.replace(ROOT + "\\", "")} references a client secret`);
      failures.push(`${file}: client secret reference`);
    }
  }
  check(found === 0, "no secrets in workflow, Bicep, Dockerfile or runbook files");
}

function readDir(dir: string): string[] {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
}

async function containerSmoke(): Promise<void> {
  note("== container smoke (build + run against the sample wiki) ==");
  if (!dockerAvailable()) {
    note("  [skip] docker not available on this machine");
    return;
  }
  const image = "wikihub-m21-eval:local";
  note("  building the image (this can take a few minutes)...");
  const build = spawnSync(
    "docker",
    ["build", "-t", image, "-f", join(ROOT, "infra", "Dockerfile"), ROOT],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  check(
    build.status === 0,
    `docker build succeeds${build.status === 0 ? "" : ": " + String(build.stderr).split("\n").slice(-8).join(" | ")}`,
  );
  if (build.status !== 0) return;

  const tmp = mkdtempSync(join(tmpdir(), "wikihub-m21-"));
  const wiki = join(tmp, "wiki");
  cpSync(join(ROOT, "fixtures", "sample-wiki"), wiki, { recursive: true });
  git(wiki, "init", "-b", "main");
  git(wiki, "config", "user.name", "Seed");
  git(wiki, "config", "user.email", "seed@x.io");
  git(wiki, "add", "-A");
  git(wiki, "commit", "-m", "Import sample wiki");

  const port = 3111;
  // Remove stale smoke containers so the port is free (a crashed earlier run
  // can leave one bound to 127.0.0.1:3111).
  const stale = spawnSync("docker", ["ps", "-aq", "--filter", "name=wikihub-eval-"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  for (const id of String(stale.stdout)
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)) {
    spawnSync("docker", ["rm", "-f", id], { stdio: "ignore" });
  }
  const container = `wikihub-eval-${Date.now()}`;
  // The container runs with NODE_ENV=production, so the dev bypass role is
  // refused; sign a real session cookie (throwaway secret) to read the wiki,
  // using the reader group from fixtures/sample-wiki/wikihub.config.json.
  const smokeSecret = "infra-check-smoke-signing-key";
  const readerGroup = "g-00000000-0000-0000-0000-000000000001";
  const sessionCookie = `wikihub_session=${signSession(
    { userId: "smoke", name: "Smoke", groups: [readerGroup] },
    smokeSecret,
  )}`;
  const run = spawnSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      container,
      `-p`,
      `127.0.0.1:${port}:3000`,
      "-e",
      "WIKIHUB_REPO=/wiki",
      "-e",
      `WIKIHUB_SESSION_SECRET=${smokeSecret}`,
      "-v",
      `${wiki}:/wiki`,
      image,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
  check(
    run.status === 0,
    `container starts: ${String(run.stdout).trim() || String(run.stderr).trim()}`,
  );
  try {
    const health = await waitFor(`http://127.0.0.1:${port}/healthz`, 60_000);
    check(health === 200, "healthz answers 200");
    const page = await fetchWithTimeout(`http://127.0.0.1:${port}/wiki/Home`, 15_000, {
      headers: { cookie: sessionCookie },
    });
    const body = page.status === 200 ? await page.text() : "";

    check(page.status === 200 && body.includes("Home"), "the sample wiki's Home page renders");
  } finally {
    spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
    rmSync(tmp, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  if (skipDocker) note("== docker smoke skipped (--skip-docker) ==");
  checkDockerfile();
  checkBicep();
  checkWorkflows();
  checkRunbook();
  checkNoSecrets();
  if (!skipDocker) await containerSmoke();
  console.log(log.join("\n"));
  if (failures.length > 0) {
    console.error(`\nFAIL: ${failures.length} failed check(s)`);
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log("\nPASS: infrastructure checks green.");
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
