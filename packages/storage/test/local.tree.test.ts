import { afterAll, beforeAll, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { existsSync, rmSync, writeFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { LocalFsStore } from "../src/index.js";

// The internal file tree cache must follow HEAD even when it moves outside
// the store (a webhook push, another CLI process, or an e2e reset). Without
// that, listFiles keeps serving the stale file list until the store's next
// own write, and the web app 404s on freshly committed pages.

let root: string;

function git(...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" });
}

beforeAll(async () => {
  root = await mkdtemp(path.join(tmpdir(), "wikihub-tree-"));
  git("init", "-b", "main");
  git("config", "user.name", "Seed");
  git("config", "user.email", "seed@x.io");
  writeFileSync(path.join(root, "Home.md"), "# Home\n\nWelcome.\n");
  git("add", "-A");
  git("commit", "-m", "Seed");
});

afterAll(() => {
  if (existsSync(root)) rmSync(root, { recursive: true, force: true });
});

it("listFiles and readFile follow a commit made outside the store", async () => {
  const store = new LocalFsStore(root);
  expect((await store.listFiles()).sort()).toEqual(["Home.md"]);

  writeFileSync(path.join(root, "New-Page.md"), "# New\n\nExternal.\n");
  git("add", "-A");
  git("commit", "-m", "external commit");

  expect((await store.listFiles()).sort()).toEqual(["Home.md", "New-Page.md"]);
  expect((await store.readFile("New-Page.md")).content).toContain("External.");
});

it("listFiles follows an external reset back to the seed", async () => {
  const store = new LocalFsStore(root);
  expect(await store.listFiles()).toHaveLength(2);
  const seed = git("log", "--format=%H", "--grep=^Seed$").trim().split("\n")[0]!;
  git("reset", "--hard", seed);
  expect((await store.listFiles()).sort()).toEqual(["Home.md"]);
  await expect(store.readFile("New-Page.md")).rejects.toThrow(/No such path/);
});
