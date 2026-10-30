// @vitest-environment node
// M16: page history from the Git log and diffs between two revisions (FR-12).
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { LocalFsStore, type Author } from "@wikihub/storage";
import { lineDiff } from "../src/lib/diff";
import { pageDiff, pageHistory } from "../src/lib/history";

const here = path.dirname(fileURLToPath(import.meta.url));
const fixtureDir = path.resolve(here, "..", "..", "..", "fixtures", "sample-wiki");
const author: Author = { name: "Test", email: "test@example.com" };

function git(dir: string, args: string[]): string {
  return execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" });
}

const tempDirs: string[] = [];

function fresh(): LocalFsStore {
  const dir = mkdtempSync(path.join(tmpdir(), "wikihub-history-"));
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

describe("lineDiff", () => {
  it("marks added, removed and unchanged lines in order", () => {
    const lines = lineDiff("a\nb\nc\n", "a\nx\nc\n");
    expect(lines.map((l) => [l.type, l.text])).toEqual([
      ["same", "a"],
      ["remove", "b"],
      ["add", "x"],
      ["same", "c"],
    ]);
  });

  it("handles empty sides and identical texts", () => {
    expect(lineDiff("", "a\nb\n").map((l) => l.type)).toEqual(["add", "add"]);
    expect(lineDiff("a\nb\n", "").map((l) => l.type)).toEqual(["remove", "remove"]);
    expect(lineDiff("same\n", "same\n")).toEqual([{ type: "same", text: "same" }]);
  });
});

describe("pageHistory", () => {
  it("lists a page edited three times in newest-first order", async () => {
    const store = fresh();
    let head = await store.head();
    let content = (await store.readFile("Home.md")).content;
    for (const message of ["edit one", "edit two", "edit three"]) {
      content += `\n\n${message}\n`;
      head = (
        await store.writeFiles({
          baseSha: head,
          writes: { "Home.md": content },
          deletes: [],
          message,
          author,
        })
      ).sha;
    }
    const entries = await pageHistory(store, "Home");
    // The three edits, newest first, then the seed commit that created it.
    expect(entries.map((e) => e.message)).toEqual(["edit three", "edit two", "edit one", "seed"]);
    for (const entry of entries) {
      expect(entry.sha).toMatch(/^[0-9a-f]{40}$/);
      expect(entry.author.name).toBe("Test");
      expect(entry.date).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it("follows revisions from before a rename through the rename", async () => {
    const store = fresh();
    let head = await store.head();
    head = (
      await store.writeFiles({
        baseSha: head,
        writes: { "Scratch.md": "# Scratch\n\nv1\n" },
        deletes: [],
        message: "create scratch",
        author,
      })
    ).sha;
    head = (
      await store.writeFiles({
        baseSha: head,
        writes: { "Scratch.md": "# Scratch\n\nv2\n" },
        deletes: [],
        message: "edit scratch",
        author,
      })
    ).sha;
    await store.writeFiles({
      baseSha: head,
      writes: { "Renamed-Scratch.md": "# Scratch\n\nv2\n" },
      deletes: ["Scratch.md"],
      message: "rename scratch",
      author,
    });
    const entries = await pageHistory(store, "Renamed-Scratch");
    expect(entries.map((e) => e.message)).toEqual([
      "rename scratch",
      "edit scratch",
      "create scratch",
    ]);
  });
});

describe("pageDiff", () => {
  it("highlights added and removed lines between two revisions", async () => {
    const store = fresh();
    const head = await store.head();
    const first = await store.writeFiles({
      baseSha: head,
      writes: { "Diff-Page.md": "one\ntwo\nthree\n" },
      deletes: [],
      message: "diff v1",
      author,
    });
    const second = await store.writeFiles({
      baseSha: first.sha,
      writes: { "Diff-Page.md": "one\nchanged\nthree\nadded\n" },
      deletes: [],
      message: "diff v2",
      author,
    });
    const lines = await pageDiff(store, "Diff-Page", first.commit!, second.commit!);
    expect(lines.map((l) => [l.type, l.text])).toEqual([
      ["same", "one"],
      ["remove", "two"],
      ["add", "changed"],
      ["same", "three"],
      ["add", "added"],
    ]);
  });

  it("treats a missing revision as an empty page", async () => {
    const store = fresh();
    const head = await store.head();
    const created = await store.writeFiles({
      baseSha: head,
      writes: { "Fresh.md": "hello\n" },
      deletes: [],
      message: "fresh",
      author,
    });
    const lines = await pageDiff(store, "Fresh", head, created.commit!);
    expect(lines).toEqual([{ type: "add", text: "hello" }]);
  });
});
