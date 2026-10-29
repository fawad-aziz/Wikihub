import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalFsStore } from "@wikihub/storage";
import { makeStore } from "../src/store.js";
import { UsageError } from "../src/args.js";

let repo: string;

beforeAll(() => {
  repo = mkdtempSync(join(tmpdir(), "wikihub-cli-store-"));
  execFileSync("git", ["init", "-b", "main", repo], { stdio: "ignore" });
  execFileSync("git", ["-C", repo, "config", "user.name", "Seed"], { stdio: "ignore" });
  execFileSync("git", ["-C", repo, "config", "user.email", "seed@x.io"], { stdio: "ignore" });
  writeFileSync(join(repo, "Home.md"), "# Home\n");
  execFileSync("git", ["-C", repo, "add", "-A"], { stdio: "ignore" });
  execFileSync("git", ["-C", repo, "commit", "-m", "seed"], { stdio: "ignore" });
});

afterAll(() => rmSync(repo, { recursive: true, force: true }));

describe("makeStore", () => {
  it("uses WIKIHUB_REPO for a single local wiki", () => {
    expect(makeStore(undefined, { WIKIHUB_REPO: repo })).toBeInstanceOf(LocalFsStore);
  });

  it("rejects when nothing is configured", () => {
    expect(() => makeStore(undefined, {})).toThrow(UsageError);
  });

  it("selects from WIKIHUB_LOCAL_REPOS", () => {
    const env = { WIKIHUB_LOCAL_REPOS: JSON.stringify({ docs: repo }) };
    expect(makeStore(undefined, env)).toBeInstanceOf(LocalFsStore);
    expect(makeStore("docs", env)).toBeInstanceOf(LocalFsStore);
    expect(() => makeStore("other", env)).toThrow(UsageError);
  });

  it("requires a wiki name when several local wikis are configured", () => {
    const env = { WIKIHUB_LOCAL_REPOS: JSON.stringify({ a: repo, b: repo }) };
    expect(() => makeStore(undefined, env)).toThrow(UsageError);
  });

  it("rejects malformed maps", () => {
    expect(() => makeStore(undefined, { WIKIHUB_LOCAL_REPOS: "not json" })).toThrow(UsageError);
    expect(() => makeStore(undefined, { WIKIHUB_LOCAL_REPOS: "[]" })).toThrow(UsageError);
    expect(() => makeStore(undefined, { WIKIHUB_LOCAL_REPOS: JSON.stringify({ a: 5 }) })).toThrow(
      UsageError,
    );
  });

  it("validates WIKIHUB_GITHUB_REPOS values", () => {
    expect(() =>
      makeStore(undefined, { WIKIHUB_GITHUB_REPOS: JSON.stringify({ w: "no-slash" }) }),
    ).toThrow(UsageError);
  });
});
