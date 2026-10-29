import { describe, it, expect } from "vitest";
import { GitHubStore } from "../src/github.js";

// Runs only against a real repository: set GITHUB_TEST_REPO=owner/repo and a
// GITHUB_TOKEN with read access. Skipped in normal CI and local runs.
const target = process.env.GITHUB_TEST_REPO;
const hasToken = Boolean(process.env.GITHUB_TOKEN ?? process.env.WIKIHUB_GITHUB_TOKEN);

describe.runIf(Boolean(target) && hasToken)("GitHubStore live (GITHUB_TEST_REPO)", () => {
  it("reads head, files and a page", async () => {
    const parts = target!.split("/");
    const owner = parts[0];
    const repo = parts[1];
    if (owner === undefined || repo === undefined)
      throw new Error("GITHUB_TEST_REPO must be owner/repo");
    const store = new GitHubStore({ owner, repo, env: process.env });
    const head = await store.head();
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    const files = await store.listFiles();
    expect(files.length).toBeGreaterThan(0);
    const log = await store.log({ limit: 5 });
    expect(log.length).toBeGreaterThan(0);
  });
});
