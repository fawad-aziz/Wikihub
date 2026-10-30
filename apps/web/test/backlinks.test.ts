// @vitest-environment node
// M17: backlinks from the link index M15 computes (FR-22).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { LocalFsStore } from "@wikihub/storage";
import { backlinksFromIndex, pageBacklinks } from "../src/lib/backlinks";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

const tempDirs: string[] = [];

function fresh(): LocalFsStore {
  const dir = mkdtempSync(path.join(tmpdir(), "wikihub-backlinks-"));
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

describe("backlinksFromIndex", () => {
  it("inverts the link index and sorts the result", () => {
    const index = {
      "B/Two": ["A", "C"],
      A: ["B/Two"],
      C: ["B/Two"],
    };
    expect(backlinksFromIndex(index, "B/Two")).toEqual(["A", "C"]);
    expect(backlinksFromIndex(index, "D")).toEqual([]);
  });
});

describe("pageBacklinks on the sample wiki", () => {
  it("matches the stored expected lists", async () => {
    const store = fresh();
    expect(await pageBacklinks(store, "Setup-Guide")).toEqual([
      "Home",
      "Setup-Guide/Tools",
      "Team-Handbook/Onboarding",
    ]);
    expect(await pageBacklinks(store, "Team-Handbook/Meetings")).toEqual([
      "Team-Handbook/Onboarding",
      "Team-Handbook/Vacation%3A-Policy",
    ]);
    expect(await pageBacklinks(store, "Architecture-Overview")).toEqual([]);
  });
});
