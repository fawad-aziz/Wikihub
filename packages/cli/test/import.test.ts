// M18: `wikihub import ado` - dry-run fetch and report (IM-01 to IM-04).
// The source is a local fixture imitating an ADO provisioned-wiki repo; the
// REST API is mocked. The report must list every planted problem and nothing
// may be written without --apply.
import { afterAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/main.js";
import { captureIo } from "../src/output.js";
import type { ImportReport } from "../src/ops/importReport.js";
import { HttpAdoRestClient, parseAdoWikiUrl, type AdoRestClient } from "../src/ops/importRest.js";
import {
  caseCollisions,
  findUnsupportedSyntax,
  overLongPaths,
  secretScan,
} from "../src/ops/importScan.js";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, "..", "..", "..", "fixtures", "ado-import-wiki");
const LONG_PATH =
  "Architecture-Requirements/Implementation-Deployment/Operations-Documentation/Reference-Manuals-Handbook/Appendix-Of-Everything";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

function tmp(name: string): string {
  const dir = mkdtempSync(join(tmpdir(), name));
  dirs.push(dir);
  return dir;
}

/** Copies the ADO fixture into a fresh temp dir with one git commit. */
function seedAdoFixture(): string {
  const dir = tmp("wikihub-import-src-");
  cpSync(FIXTURE, dir, { recursive: true });
  const args: string[][] = [
    ["init", "-b", "main"],
    ["config", "user.name", "Seed"],
    ["config", "user.email", "seed@x.io"],
    ["add", "-A"],
    ["commit", "-m", "ADO wiki as exported"],
  ];
  for (const a of args) execFileSync("git", ["-C", dir, ...a], { stdio: "ignore" });
  return dir;
}

function gitOut(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
}

function mockRest(map: Record<string, string>): AdoRestClient {
  return { fetchPageIdMap: async () => map };
}

async function importCli(
  args: string[],
  env: NodeJS.ProcessEnv = {},
  rest?: AdoRestClient,
): Promise<{ code: number; out: string; err: string }> {
  const { io, out, err } = captureIo();
  const code = await run(args, io, env, rest ? { adoRest: rest } : undefined);
  return { code, out: out.join("\n"), err: err.join("\n") };
}

function readReport(outDir: string): ImportReport {
  return JSON.parse(readFileSync(join(outDir, "report.json"), "utf8")) as ImportReport;
}

describe("wikihub import ado (dry run against a local ADO fixture)", () => {
  it("lists every planted problem in report.json", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out],
      {},
      mockRest({ "101": "Home", "201": "Tools", "202": "tools" }),
    );
    expect(res.code).toBe(0);
    const findings = readReport(out).findings;
    expect(findings.brokenLinks.some((x) => x.path === "Home" && x.detail === "Missing-Page")).toBe(
      true,
    );
    expect(findings.orphanFiles.some((x) => x.path === "Orphaned")).toBe(true);
    expect(findings.caseCollisions.some((c) => c.paths.join(",") === "Tools.md,tools.md")).toBe(
      true,
    );
    expect(findings.overLongPaths.some((p) => p.path === LONG_PATH && p.limit === 120)).toBe(true);
    expect(
      findings.unsupportedSyntax.some(
        (u) => u.path === "Release-Notes" && u.syntax.startsWith('{code type="bash"'),
      ),
    ).toBe(true);
    expect(findings.secrets.some((s) => s.path === "Home" && s.pattern === "github-pat")).toBe(
      true,
    );
    const report = readReport(out);
    expect(report.pageIdMap).toEqual({ "101": "Home", "201": "Tools", "202": "tools" });
    expect(report.counts.pages).toBe(12);
    expect(report.counts.attachments).toBe(1);
    expect(report.dryRun).toBe(true);
  });

  it("writes a human-readable report.md covering every section", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out],
      {},
      mockRest({ "201": "Tools", "202": "tools" }),
    );
    expect(res.code).toBe(0);
    const md = readFileSync(join(out, "report.md"), "utf8");
    for (const heading of [
      "Broken links",
      "Orphan files",
      "Case collisions",
      "Over-long paths",
      "Unsupported syntax",
      "Secrets",
    ]) {
      expect(md).toContain(heading);
    }
    for (const needle of [
      "Missing-Page",
      "Orphaned",
      "tools.md",
      LONG_PATH,
      "ghp_",
      'type="bash"',
    ]) {
      expect(md).toContain(needle);
    }
  });

  it("dry run writes only the report files and never touches the source", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const before = gitOut(src, "rev-parse", "HEAD").trim();
    const res = await importCli(["import", "ado", "--source", src, "--out", out], {}, mockRest({}));
    expect(res.code).toBe(0);
    expect(gitOut(src, "rev-parse", "HEAD").trim()).toBe(before);
    expect(gitOut(src, "status", "--porcelain")).toBe("");
    expect(readdirSync(out).sort()).toEqual(["report.json", "report.md"]);
  });

  it("--apply changes nothing in the wiki either (M18 is report-only)", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const before = gitOut(src, "rev-parse", "HEAD").trim();
    const res = await importCli(
      ["import", "ado", "--source", src, "--out", out, "--apply"],
      {},
      mockRest({}),
    );
    expect(res.code).toBe(0);
    expect(gitOut(src, "rev-parse", "HEAD").trim()).toBe(before);
    expect(gitOut(src, "status", "--porcelain")).toBe("");
    const report = readReport(out);
    expect(report.dryRun).toBe(false);
    expect(Array.isArray(report.notes) && report.notes.length > 0).toBe(true);
  });

  it("IM-02: re-running on unchanged input adds no commits and reproduces the report", async () => {
    const src = seedAdoFixture();
    const out = tmp("wikihub-import-out-");
    const first = await importCli(
      ["import", "ado", "--source", src, "--out", out],
      {},
      mockRest({}),
    );
    expect(first.code).toBe(0);
    const before = readFileSync(join(out, "report.json"), "utf8");
    const second = await importCli(
      ["import", "ado", "--source", src, "--out", out],
      {},
      mockRest({}),
    );
    expect(second.code).toBe(0);
    expect(gitOut(src, "rev-list", "--count", "HEAD").trim()).toBe("1");
    const clean = (text: string): string => {
      const j = JSON.parse(text) as Record<string, unknown>;
      delete j.generatedAt;
      return JSON.stringify(j);
    };
    expect(clean(readFileSync(join(out, "report.json"), "utf8"))).toBe(clean(before));
  });

  it("IM-08: rejects a token passed on the command line", async () => {
    const src = seedAdoFixture();
    const res = await importCli(
      ["import", "ado", "--source", src, "--token", "ghp_abcdefghijklmnopqrstuvwxyz0123456789"],
      {},
    );
    expect(res.code).toBe(6);
    expect(res.err).toContain("WIKIHUB_ADO_TOKEN");
  });

  it("a remote source without the token env var fails cleanly", async () => {
    const out = tmp("wikihub-import-out-");
    const res = await importCli(
      ["import", "ado", "--source", "https://dev.azure.com/org/proj/_git/proj.wiki", "--out", out],
      {},
    );
    expect(res.code).toBe(6);
    expect(res.err).toContain("WIKIHUB_ADO_TOKEN");
  });

  it("only the `ado` subcommand exists", async () => {
    const res = await importCli(["import", "github"], {});
    expect(res.code).toBe(6);
    expect(res.err).toContain("ado");
  });
});

describe("import scanners", () => {
  it("caseCollisions groups case-insensitively", () => {
    expect(caseCollisions(["Tools.md", "tools.md", "Home.md"])).toEqual([
      { lower: "tools.md", paths: ["Tools.md", "tools.md"] },
    ]);
    expect(caseCollisions(["a.md", "b.md"])).toEqual([]);
  });

  it("overLongPaths flags only paths beyond the limit", () => {
    expect(overLongPaths(["short", "x".repeat(121)], 120)).toEqual([
      { path: "x".repeat(121), length: 121, limit: 120 },
    ]);
    expect(overLongPaths(["x".repeat(120)], 120)).toEqual([]);
  });

  it("findUnsupportedSyntax reports ADO blocks but ignores fenced code", () => {
    const pages = {
      A: '{toc}\n\n```bash\n{code type="x"}\n```\n',
      B: '{include file="other.md"}\ncontent\n{include}\n',
      C: "plain page\n",
    };
    expect(findUnsupportedSyntax(pages)).toEqual([
      { path: "A", line: 1, syntax: "{toc}" },
      { path: "B", line: 1, syntax: '{include file="other.md"}' },
    ]);
  });

  it("secretScan masks matches and finds nothing clean", () => {
    expect(secretScan({ P: "key AKIAABCDEFGHIJKLMNOP\n" })).toEqual([
      { path: "P", line: 1, pattern: "aws-access-key-id", match: "AKIA***" },
    ]);
    expect(secretScan({ P: "clean text\n" })).toEqual([]);
  });
});

describe("HttpAdoRestClient (mocked REST responses)", () => {
  it("resolves the wiki id and maps page ids to paths", async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchMock = vi.fn(async (url: string, init?: { headers?: Record<string, string> }) => {
      const u = String(url);
      calls.push({ url: u, headers: (init?.headers ?? {}) as Record<string, string> });
      const body = u.includes("/_apis/wiki/wikis?")
        ? { count: 1, value: [{ id: 7, name: "proj.wiki" }] }
        : {
            count: 2,
            value: [
              { id: 101, path: "Home" },
              { id: 102, path: "Setup-Guide" },
            ],
          };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    const client = new HttpAdoRestClient(
      { baseUrl: "https://dev.azure.com/org/proj", wikiName: "proj.wiki" },
      "tok-123",
      fetchMock as unknown as typeof fetch,
    );
    expect(await client.fetchPageIdMap()).toEqual({ "101": "Home", "102": "Setup-Guide" });
    expect(calls[0]!.url).toBe("https://dev.azure.com/org/proj/_apis/wiki/wikis?api-version=7.1");
    expect(calls[1]!.url).toBe(
      "https://dev.azure.com/org/proj/_apis/wiki/wikis/7/pages?api-version=7.1",
    );
    const expected = "Basic " + Buffer.from(":tok-123").toString("base64");
    expect(calls[0]!.headers.Authorization).toBe(expected);
    expect(calls[1]!.headers.Authorization).toBe(expected);
  });

  it("parseAdoWikiUrl extracts the base url and wiki name", () => {
    expect(parseAdoWikiUrl("https://dev.azure.com/org/proj/_git/proj.wiki")).toEqual({
      baseUrl: "https://dev.azure.com/org/proj",
      wikiName: "proj.wiki",
    });
    expect(parseAdoWikiUrl("https://github.com/o/r")).toBeNull();
  });
});
