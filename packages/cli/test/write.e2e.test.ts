import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cli, gitCount, jsonOf, rmTree, seedWiki } from "./helpers.js";

let repo: string;
let scratch: string;
let contentCounter = 0;

beforeAll(() => {
  // Start from a lint-clean copy: no orphan page, no orphan attachment.
  repo = seedWiki(["Old-Notes.md", ".attachments/orphan-attachment.txt"]);
  // LocalFsStore stages everything (git add -A), so content files live outside the repo.
  scratch = mkdtempSync(join(tmpdir(), "wikihub-cli-scratch-"));
});

afterAll(() => {
  rmTree(repo);
  rmTree(scratch);
});

function content(body: string): string {
  const file = join(scratch, `content-${contentCounter++}.md`);
  writeFileSync(file, body, "utf8");
  return file;
}

const orderFile = (dir: string): string[] =>
  readFileSync(join(repo, dir === "" ? ".order" : `${dir}/.order`), "utf8")
    .split("\n")
    .filter((s) => s.length > 0);

async function expectLintClean(): Promise<void> {
  const result = await cli(["lint", "--json"], repo);
  expect(result.code).toBe(0);
  const json = jsonOf(result);
  expect(json.errors).toBe(0);
  expect(json.warnings).toBe(0);
}

describe("wikihub write operations (M8)", () => {
  it("create: adds a page and lists it in the parent .order", async () => {
    const start = gitCount(repo);
    const json = jsonOf(
      await cli(
        [
          "create",
          "--parent",
          "Team Handbook",
          "--title",
          "Onboarding Checklist",
          "--content-file",
          content("# Onboarding Checklist\n\n- Day 1: laptop\n"),
          "--json",
        ],
        repo,
      ),
    );
    expect(json.path).toBe("Team-Handbook/Onboarding-Checklist");
    expect(String(json.commit)).toMatch(/^[0-9a-f]{40}$/);
    expect(gitCount(repo)).toBe(start + 1);
    expect(orderFile("Team-Handbook")).toEqual([
      "Onboarding",
      "Meetings",
      "Vacation%3A-Policy",
      "Code-Review",
      "Onboarding-Checklist",
    ]);
    await expectLintClean();
  });

  it("create: --after inserts into the middle of the root .order", async () => {
    const start = gitCount(repo);
    const json = jsonOf(
      await cli(
        [
          "create",
          "--parent",
          "",
          "--title",
          "Zeta",
          "--after",
          "Home",
          "--content-file",
          content("# Zeta\n"),
          "--json",
        ],
        repo,
      ),
    );
    expect(json.path).toBe("Zeta");
    expect(gitCount(repo)).toBe(start + 1);
    expect(orderFile("")).toEqual([
      "Home",
      "Zeta",
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "FAQ",
      "Tips-%26-Tricks",
    ]);
    jsonOf(await cli(["delete", "Zeta", "--json"], repo));
    expect(orderFile("")).toEqual([
      "Home",
      "Setup-Guide",
      "CI-%2D-Pipeline",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "FAQ",
      "Tips-%26-Tricks",
    ]);
    await expectLintClean();
  });

  it("create: refuses an existing title with a conflict", async () => {
    const before = gitCount(repo);
    const result = await cli(
      [
        "create",
        "--parent",
        "",
        "--title",
        "Home",
        "--content-file",
        content("# Home again\n"),
        "--json",
      ],
      repo,
    );
    expect(result.code).toBe(2);
    expect(jsonOf(result)).toMatchObject({
      error: "conflict",
      details: { reason: "already_exists", path: "Home" },
    });
    expect(gitCount(repo)).toBe(before);
  });

  it("create: refuses invalid titles and unknown parents", async () => {
    const badTitle = await cli(
      [
        "create",
        "--parent",
        "",
        "--title",
        "Bad/Title",
        "--content-file",
        content("# x\n"),
        "--json",
      ],
      repo,
    );
    expect(badTitle.code).toBe(3);
    expect(jsonOf(badTitle)).toMatchObject({
      error: "invalid_title",
      details: { reason: expect.any(String) },
    });
    const noParent = await cli(
      [
        "create",
        "--parent",
        "Nope",
        "--title",
        "Fine",
        "--content-file",
        content("# x\n"),
        "--json",
      ],
      repo,
    );
    expect(noParent.code).toBe(1);
    expect(jsonOf(noParent)).toMatchObject({ error: "not_found" });
  });

  it("create: --pr warns on a store without PR support", async () => {
    const json = jsonOf(
      await cli(
        [
          "create",
          "--parent",
          "",
          "--title",
          "Pr-Page",
          "--content-file",
          content("# PR page\n"),
          "--pr",
          "--json",
        ],
        repo,
      ),
    );
    expect(String(json.warning)).toMatch(/PR mode/);
    expect(String(json.commit)).toMatch(/^[0-9a-f]{40}$/);
    jsonOf(await cli(["delete", "Pr-Page", "--json"], repo));
    await expectLintClean();
  });

  it("update: applies a change guarded by --if-sha and conflicts on a stale sha", async () => {
    const readJson = jsonOf(await cli(["read", "Release-Notes", "--json"], repo));
    const oldSha = String(readJson.sha);
    const file = content(`${readJson.content}\n\n## 0.3.0\n\n- Shipped Wikihub\n`);
    const updated = jsonOf(
      await cli(
        ["update", "Release-Notes", "--content-file", file, "--if-sha", oldSha, "--json"],
        repo,
      ),
    );
    expect(updated.path).toBe("Release-Notes");
    expect(updated.sha).not.toBe(oldSha);
    expect(String(updated.commit)).toMatch(/^[0-9a-f]{40}$/);

    const stale = await cli(
      ["update", "Release-Notes", "--content-file", file, "--if-sha", oldSha, "--json"],
      repo,
    );
    expect(stale.code).toBe(2);
    expect(jsonOf(stale)).toMatchObject({
      error: "conflict",
      details: { path: "Release-Notes", baseSha: oldSha, currentSha: updated.sha },
    });
  });

  it("move: rewrites inbound links and preserves the source .order index", async () => {
    const start = gitCount(repo);
    const json = jsonOf(
      await cli(["move", "CI-%2D-Pipeline", "--to", "Team Handbook", "--json"], repo),
    );
    expect(json.moved).toEqual({ from: "CI-%2D-Pipeline", to: "Team-Handbook/CI-%2D-Pipeline" });
    expect(json.rewritten).toEqual(["Home"]);
    expect(gitCount(repo)).toBe(start + 1);
    expect(readFileSync(join(repo, "Home.md"), "utf8")).toContain(
      "[CI - Pipeline](Team-Handbook/CI-%2D-Pipeline.md)",
    );
    expect(orderFile("")).toEqual([
      "Home",
      "Setup-Guide",
      "Team-Handbook",
      "Release-Notes",
      "Architecture-Overview",
      "QA-Checklist",
      "FAQ",
      "Tips-%26-Tricks",
    ]);
    expect(orderFile("Team-Handbook")).toEqual([
      "Onboarding",
      "Meetings",
      "CI-%2D-Pipeline",
      "Vacation%3A-Policy",
      "Code-Review",
      "Onboarding-Checklist",
    ]);
    await expectLintClean();
  });

  it("move: renames a root page without rewriting anything", async () => {
    const json = jsonOf(
      await cli(
        ["move", "FAQ", "--to", "", "--title", "Frequently Asked Questions", "--json"],
        repo,
      ),
    );
    expect(json.moved).toEqual({ from: "FAQ", to: "Frequently-Asked-Questions" });
    expect(json.rewritten).toEqual([]);
    expect(orderFile("")).toContain("Frequently-Asked-Questions");
    await expectLintClean();
  });

  it("move: refuses a rename that collides with an existing page", async () => {
    const before = gitCount(repo);
    const result = await cli(
      ["move", "Release-Notes", "--to", "", "--title", "Home", "--json"],
      repo,
    );
    expect(result.code).toBe(2);
    expect(jsonOf(result)).toMatchObject({
      error: "conflict",
      details: { reason: "already_exists", path: "Home" },
    });
    expect(gitCount(repo)).toBe(before);
  });

  it("delete: removes the page, its sub-pages and the .order entry", async () => {
    const start = gitCount(repo);
    const json = jsonOf(await cli(["delete", "Setup Guide", "--json"], repo));
    expect(json.deleted).toBe("Setup-Guide");
    expect(json.children).toEqual([
      "Setup-Guide/Linux",
      "Setup-Guide/Tools",
      "Setup-Guide/Windows",
    ]);
    expect(gitCount(repo)).toBe(start + 1);
    expect(orderFile("")).not.toContain("Setup-Guide");
    // Inbound links from Home and Onboarding are now broken - lint reports exactly those.
    const lint = await cli(["lint", "--json"], repo);
    expect(lint.code).toBe(7);
    const lintJson = jsonOf(lint);
    expect(lintJson.errors).toBe(2);
    expect(lintJson.warnings).toBe(0);
    const broken = (lintJson.issues as Array<{ rule: string; path: string }>)
      .filter((i) => i.rule === "broken-link")
      .map((i) => i.path)
      .sort();
    expect(broken).toEqual(["Home", "Team-Handbook/Onboarding"]);
  });
});
