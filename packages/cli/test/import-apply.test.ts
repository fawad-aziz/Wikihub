// M19: `wikihub import ado --apply` - transform, write, redirects (IM-05 to
// IM-09). Written from the milestone "Done when" list: a second --apply on
// unchanged input makes zero commits; after a trial import lint is clean;
// large files are flagged in the report. The web half of "old ?pageId= URLs
// land on the right page" is covered by apps/web/test/redirect-route.test.ts.
import { afterAll, describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/main.js";
import { captureIo } from "../src/output.js";
import type { ImportReport } from "../src/ops/importReport.js";
import type { AdoRestClient } from "../src/ops/importRest.js";

const here = dirname(fileURLToPath(import.meta.url));
const CLEAN_FIXTURE = join(here, "..", "..", "..", "fixtures", "ado-clean-wiki");
const ADO_FIXTURE = join(here, "..", "..", "..", "fixtures", "ado-import-wiki");
const GUID = "8f3c1a2b-4d5e-6f70-8192-a3b4c5d6e7f8";
const UNKNOWN_GUID = "00000000-0000-0000-0000-00000000dead";
const PAGE_ID_MAP = { "501": "Setup-Guide/Windows" };
const USER_MAP = { [GUID]: "Jane Doe" };
const WORKITEM_BASE = "https://dev.azure.com/org/proj";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tmp(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), name));
  dirs.push(dir);
  return dir;
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
}

function gitAs(
  root: string,
  who: { name: string; email: string; date: string },
  ...args: string[]
): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: who.name,
      GIT_AUTHOR_EMAIL: who.email,
      GIT_COMMITTER_NAME: who.name,
      GIT_COMMITTER_EMAIL: who.email,
      GIT_AUTHOR_DATE: who.date,
      GIT_COMMITTER_DATE: who.date,
    },
  });
}

function mockRest(map: Record<string, string>, users: Record<string, string> = {}): AdoRestClient {
  return { fetchPageIdMap: async () => map, fetchUserMap: async () => users };
}

async function importCli(
  args: string[],
  env: NodeJS.ProcessEnv,
  rest?: AdoRestClient,
): Promise<{ code: number; out: string; err: string }> {
  const { io, out, err } = captureIo();
  const code = await run(args, io, env, rest ? { adoRest: rest } : undefined);
  return { code, out: out.join("\n"), err: err.join("\n") };
}

function readReport(outDir: string): ImportReport {
  return JSON.parse(readFileSync(join(outDir, "report.json"), "utf8")) as ImportReport;
}

/** Fresh empty target repo (a clean GitHub repo before cutover). */
function freshTarget(): string {
  const dir = tmp("wikihub-import-target-");
  git(dir, "init", "-b", "main");
  return dir;
}

function commitCount(dir: string): number {
  try {
    return Number(git(dir, "rev-list", "--count", "HEAD").trim());
  } catch {
    return 0;
  }
}

/** Copies the clean fixture into a fresh temp dir with one committed state. */
function seedCleanSource(): string {
  const dir = tmp("wikihub-import-src-");
  cpSync(CLEAN_FIXTURE, dir, { recursive: true });
  git(dir, "init", "-b", "main");
  git(dir, "add", "-A");
  gitAs(
    dir,
    { name: "Seed", email: "seed@x.io", date: "2026-01-02T10:00:00+00:00" },
    "commit",
    "-m",
    "ADO wiki as exported",
  );
  return dir;
}

/** Copies the M18 ADO fixture (with planted problems) into a fresh temp dir. */
function seedAdoFixture(): string {
  const dir = tmp("wikihub-import-src-");
  cpSync(ADO_FIXTURE, dir, { recursive: true });
  git(dir, "init", "-b", "main");
  git(dir, "add", "-A");
  gitAs(
    dir,
    { name: "Seed", email: "seed@x.io", date: "2026-01-02T10:00:00+00:00" },
    "commit",
    "-m",
    "ADO wiki as exported",
  );
  return dir;
}

describe("wikihub import ado --apply", () => {
  it("IM-05: --squash writes one commit, generates redirects.json, and lint is clean", async () => {
    const src = seedCleanSource();
    const target = freshTarget();
    const out = tmp("wikihub-import-out-");
    const args = [
      "import",
      "ado",
      "--source",
      src,
      "--out",
      out,
      "--apply",
      "--squash",
      "--workitem-base",
      WORKITEM_BASE,
    ];
    const res = await importCli(args, { WIKIHUB_REPO: target }, mockRest(PAGE_ID_MAP, USER_MAP));
    expect(res.code).toBe(0);
    expect(commitCount(target)).toBe(1);
    const report = readReport(out);
    expect(report.dryRun).toBe(false);
    expect(report.apply).not.toBeNull();
    expect(report.apply!.mode).toBe("squash");
    expect(report.apply!.commits).toBe(1);
    const redirects = JSON.parse(readFileSync(join(target, "redirects.json"), "utf8")) as Record<
      string,
      string
    >;
    expect(redirects["501"]).toBe("Setup-Guide/Windows");
    const home = readFileSync(join(target, "Home.md"), "utf8");
    expect(home).toContain("[Windows setup](Setup-Guide/Windows)");
    expect(home).toContain(`[#1234](${WORKITEM_BASE}/_workitems/edit/1234)`);
    expect(home).toContain("@Jane Doe");
    expect(home).not.toContain(GUID);
    const lint = await importCli(["lint", "--json"], { WIKIHUB_REPO: target });
    expect(lint.code).toBe(0);
    const lintData = JSON.parse(lint.out) as { errors: number; warnings: number };
    expect(lintData.errors).toBe(0);
    expect(lintData.warnings).toBe(0);
  });

  it("IM-02: a second --apply on unchanged input makes zero commits (squash and replay)", async () => {
    const src = seedCleanSource();
    const rest = mockRest(PAGE_ID_MAP, USER_MAP);
    const out1 = tmp("wikihub-import-out-");
    const out2 = tmp("wikihub-import-out-");
    const squash = ["import", "ado", "--source", src, "--out", out1, "--apply", "--squash"];
    const target = freshTarget();
    await importCli(squash, { WIKIHUB_REPO: target }, rest);
    expect(commitCount(target)).toBe(1);
    const second = await importCli(squash, { WIKIHUB_REPO: target }, rest);
    expect(second.code).toBe(0);
    expect(commitCount(target)).toBe(1);
    expect(readReport(out1).apply!.commits).toBe(0);
    expect(readReport(out1).apply!.noOp).toBe(true);

    const replayTarget = freshTarget();
    const replay = ["import", "ado", "--source", src, "--out", out2, "--apply"];
    await importCli(replay, { WIKIHUB_REPO: replayTarget }, rest);
    expect(commitCount(replayTarget)).toBe(1);
    await importCli(replay, { WIKIHUB_REPO: replayTarget }, rest);
    expect(commitCount(replayTarget)).toBe(1);
    expect(readReport(out2).apply!.noOp).toBe(true);
  });

  it("IM-05/IM-06: replay preserves history, mailmapped authors and dates", async () => {
    const src = seedCleanSource();
    writeFileSync(join(src, ".mailmap"), "New <new@x.io> old@x.io\n");
    const home = readFileSync(join(src, "Home.md"), "utf8");
    writeFileSync(join(src, "Home.md"), home + "\nEdited in the second commit.\n");
    git(src, "add", "-A");
    gitAs(
      src,
      { name: "Old", email: "old@x.io", date: "2026-02-03T11:30:00+00:00" },
      "commit",
      "-m",
      "second",
    );
    const target = freshTarget();
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out, "--apply"],
      { WIKIHUB_REPO: target },
      mockRest(PAGE_ID_MAP, USER_MAP),
    );
    expect(res.code).toBe(0);
    expect(commitCount(target)).toBe(2);
    const log = git(target, "log", "--reverse", "--date=iso-strict", "--format=%an <%ae> %ad %s")
      .trim()
      .split("\n");
    expect(log).toHaveLength(2);
    expect(log[0]!).toContain("Seed <seed@x.io>");
    expect(log[0]!).toContain("2026-01-02T10:00:00"); // iso-strict may render UTC as Z or +00:00
    expect(log[0]!).toContain("ADO wiki as exported");
    expect(log[1]!).toContain("New <new@x.io>");
    expect(log[1]!).not.toContain("old@x.io");
    expect(log[1]!).toContain("2026-02-03T11:30:00"); // iso-strict may render UTC as Z or +00:00
    expect(log[1]!).toContain("second");
    expect(readFileSync(join(target, ".mailmap"), "utf8")).toBe("New <new@x.io> old@x.io\n");
  });

  it("IM-09: --delta applies only the changes since the last import commit", async () => {
    const src = seedCleanSource();
    const target = freshTarget();
    const out = tmp("wikihub-import-out-");
    const rest = mockRest(PAGE_ID_MAP, USER_MAP);
    const base = ["import", "ado", "--source", src, "--out", out];
    await importCli([...base, "--apply", "--squash"], { WIKIHUB_REPO: target }, rest);
    expect(commitCount(target)).toBe(1);

    const home = readFileSync(join(src, "Home.md"), "utf8");
    writeFileSync(
      join(src, "Home.md"),
      home.replace("See #1234 for details", "See #1234 for more details"),
    );
    writeFileSync(join(src, "Checklist.md"), "# Checklist\n\n- done\n");
    const order = readFileSync(join(src, ".order"), "utf8");
    writeFileSync(join(src, ".order"), order.replace("Setup-Guide", "Setup-Guide\nChecklist"));
    git(src, "add", "-A");
    gitAs(
      src,
      { name: "Seed", email: "seed@x.io", date: "2026-03-04T09:00:00+00:00" },
      "commit",
      "-m",
      "post-import change",
    );

    const res = await importCli([...base, "--apply", "--delta"], { WIKIHUB_REPO: target }, rest);
    expect(res.code).toBe(0);
    expect(commitCount(target)).toBe(2);
    const changed = git(target, "show", "--name-only", "--format=", "HEAD")
      .trim()
      .split("\n")
      .sort();
    expect(changed).toEqual([".order", "Checklist.md", "Home.md"]);

    const again = await importCli([...base, "--apply", "--delta"], { WIKIHUB_REPO: target }, rest);
    expect(again.code).toBe(0);
    expect(commitCount(target)).toBe(2);
    expect(readReport(out).apply!.commits).toBe(0);
    expect(readReport(out).apply!.noOp).toBe(true);
  });

  it("IM-07: files over --max-file-size are flagged in the report", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out, "--max-file-size", "20"],
      {},
      mockRest({}),
    );
    expect(res.code).toBe(0);
    const hit = readReport(out).largeFiles.find((f) => f.path === ".attachments/diagram.png");
    expect(hit).toBeDefined();
    expect(hit!.bytes).toBe(34);
    expect(hit!.limit).toBe(20);
  });

  it("IM-03: unresolved pageIds and mentions are reported and left in place", async () => {
    const src = seedCleanSource();
    const home = readFileSync(join(src, "Home.md"), "utf8");
    writeFileSync(
      join(src, "Home.md"),
      home + `\n[lost](/wiki/legacy?pageId=999) by @<${UNKNOWN_GUID}>\n`,
    );
    git(src, "add", "-A");
    gitAs(
      src,
      { name: "Seed", email: "seed@x.io", date: "2026-03-04T09:00:00+00:00" },
      "commit",
      "-m",
      "unresolvable refs",
    );
    const target = freshTarget();
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out, "--apply", "--squash"],
      { WIKIHUB_REPO: target },
      mockRest(PAGE_ID_MAP, USER_MAP),
    );
    expect(res.code).toBe(0);
    const report = readReport(out);
    expect(report.unresolved.pageIds).toContain("999");
    expect(report.unresolved.mentions).toContain(UNKNOWN_GUID);
    const written = readFileSync(join(target, "Home.md"), "utf8");
    expect(written).toContain("[lost](/wiki/legacy?pageId=999)");
    expect(written).toContain(`@<${UNKNOWN_GUID}>`);
  });
});
