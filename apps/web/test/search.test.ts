// @vitest-environment node
// M15: in-process search over the sample wiki (FR-11).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { searchWiki } from "../src/lib/search";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

const tempDirs: string[] = [];

/** A fresh scratch copy of the sample wiki. */
function fresh(): LocalFsStore {
  const dir = mkdtempSync(path.join(tmpdir(), "wikihub-search-"));
  tempDirs.push(dir);
  cpSync(fixtureDir, dir, { recursive: true });
  git(dir, ["init", "-b", "main"]);
  git(dir, ["add", "-A"]);
  git(dir, ["-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "-m", "seed"]);
  return new LocalFsStore(dir);
}

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

/** Ten stored queries with the expected top result on the sample wiki. */
const STORED_QUERIES: Array<{ query: string; top: string }> = [
  { query: "pipeline", top: "CI-%2D-Pipeline" },
  { query: "handbook", top: "Team-Handbook" },
  { query: "sanitize", top: "FAQ" },
  { query: "checklist", top: "QA-Checklist" },
  { query: "vacation", top: "Team-Handbook/Vacation%3A-Policy" },
  { query: "onboarding", top: "Team-Handbook/Onboarding" },
  { query: "dark mode", top: "QA-Checklist" },
  { query: "tarball", top: "Setup-Guide/Linux" },
  { query: "standup", top: "Team-Handbook/Meetings" },
  { query: "tricks", top: "Tips-%26-Tricks" },
];

describe("searchWiki", () => {
  it("returns the expected top result for the 10 stored queries", async () => {
    const store = fresh();
    for (const { query, top } of STORED_QUERIES) {
      const results = await searchWiki(store, query);
      expect(results.length, `query "${query}"`).toBeGreaterThan(0);
      expect(results[0]!.path, `query "${query}"`).toBe(top);
      expect(results[0]!.snippet, `query "${query}"`).toContain("<mark>");
    }
  });

  it("ranks title matches above body matches", async () => {
    const store = fresh();
    const results = await searchWiki(store, "checklist");
    expect(results[0]!.path).toBe("QA-Checklist");
    expect(results[0]!.titleMatch).toBe(true);
    const bodyHit = results.find((r) => r.path === "Team-Handbook/Code-Review");
    expect(bodyHit).toBeDefined();
    expect(bodyHit!.titleMatch).toBe(false);
    expect(results.indexOf(results[0]!)).toBeLessThan(results.indexOf(bodyHit!));
  });

  it("a new commit changes results without restarting the server", async () => {
    const store = fresh();
    expect(await searchWiki(store, "zebra")).toEqual([]);
    await store.writeFiles({
      baseSha: await store.head(),
      writes: { "Zebra.md": "# Zebra\n\nA zebra crossing the road.\n" },
      deletes: [],
      message: "Add Zebra",
      author: { name: "Test", email: "test@example.com" },
    });
    const results = await searchWiki(store, "zebra");
    expect(results.map((r) => r.path)).toEqual(["Zebra"]);
    expect(results[0]!.snippet).toContain("<mark>zebra</mark>");
  });
});
