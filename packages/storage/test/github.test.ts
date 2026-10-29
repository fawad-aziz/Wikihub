import { describe, it, expect } from "vitest";
import { storeContract } from "../src/contract.js";
import { apiError, makeFakeStore } from "./github-fake.js";
import { GitHubStore } from "../src/github.js";
import { NetworkStoreError } from "../src/gitclient.js";

const SEED = {
  "Home.md": "# Home\n\nWelcome.\n",
  "Setup-Guide/Windows.md": "# Windows\n\nSteps.\n",
};

storeContract("GitHubStore (fake)", () => makeFakeStore(SEED).store);

describe("GitHubStore behaviour", () => {
  it("is a no-op when the content is unchanged", async () => {
    const { store, fake } = makeFakeStore(SEED);
    const base = await store.head();
    const res = await store.writeFiles({
      baseSha: base,
      writes: { "Home.md": SEED["Home.md"] },
      deletes: [],
      message: "noop",
      author: { name: "A", email: "a@x" },
    });
    expect(res).toEqual({ sha: base, commit: null, pr: null });
    expect(fake.commitCount).toBe(1);
  });

  it("keeps untouched files and applies deletes in a single commit", async () => {
    const { store, fake } = makeFakeStore(SEED);
    const base = await store.head();
    await store.writeFiles({
      baseSha: base,
      writes: { "Setup-Guide/Linux.md": "# Linux\n" },
      deletes: ["Setup-Guide/Windows.md"],
      message: "swap",
      author: { name: "A", email: "a@x" },
    });
    expect(fake.commitCount).toBe(2);
    expect(await store.listFiles()).toEqual(["Home.md", "Setup-Guide/Linux.md"]);
    const log = await store.log({ limit: 1 });
    expect(log[0]?.message).toBe("swap");
  });

  it("creates a PR branch and pull request when pr is requested", async () => {
    const { store, fake } = makeFakeStore(SEED);
    const base = await store.head();
    const res = await store.writeFiles({
      baseSha: base,
      writes: { "Pr-Page.md": "# PR\n" },
      deletes: [],
      message: "via PR",
      author: { name: "A", email: "a@x" },
      pr: true,
    });
    expect(res.pr).not.toBeNull();
    expect(res.pr!.number).toBe(1);
    expect(res.pr!.branch).toMatch(/^wikihub\/pr-/);
    // The base branch must not have moved.
    expect(await store.head()).toBe(base);
    expect(fake.pullsCreated).toHaveLength(1);
    expect(fake.pullsCreated[0]).toEqual({ title: "via PR", head: res.pr!.branch, base: "main" });
  });

  it("maps API errors to stable codes", async () => {
    const { store, fake } = makeFakeStore(SEED);
    fake.failNext = apiError(404, "Not Found");
    await expect(store.listFiles()).rejects.toMatchObject({ code: "not_found" });

    fake.failNext = apiError(409, "Request failed");
    await expect(store.head()).rejects.toMatchObject({ code: "conflict" });

    fake.failNext = apiError(422, "Validation Failed");
    await expect(store.head()).rejects.toMatchObject({ code: "forbidden" });

    fake.failNext = apiError(403, "Resource not accessible by integration");
    await expect(store.head()).rejects.toMatchObject({ code: "forbidden" });

    fake.failNext = apiError(403, "API rate limit exceeded for user", {
      "x-ratelimit-remaining": "0",
    });
    await expect(store.head()).rejects.toMatchObject({ code: "rate_limited" });

    fake.failNext = apiError(500, "Internal Server Error");
    await expect(store.head()).rejects.toBeInstanceOf(NetworkStoreError);

    fake.failNext = new Error("socket hang up");
    await expect(store.head()).rejects.toBeInstanceOf(NetworkStoreError);
  });

  it("computes retryAfterMs from x-ratelimit-reset", async () => {
    const { store, fake } = makeFakeStore(SEED);
    const resetSeconds = Math.floor(Date.now() / 1000) + 42;
    fake.failNext = apiError(429, "rate limit", { "x-ratelimit-reset": String(resetSeconds) });
    const err = await store.head().catch((e) => e);
    expect(err).toMatchObject({ code: "rate_limited" });
    const retryAfterMs = (err as { details: Record<string, unknown> }).details.retryAfterMs;
    expect(typeof retryAfterMs).toBe("number");
    expect(retryAfterMs as number).toBeGreaterThanOrEqual(30000);
    expect(retryAfterMs as number).toBeLessThanOrEqual(43000);
  });

  it("refuses to run without a token when no client is injected", async () => {
    const store = new GitHubStore({ owner: "o", repo: "r", env: {} });
    await expect(store.head()).rejects.toMatchObject({
      code: "forbidden",
      details: { reason: "no_token" },
    });
  });

  it("filters log by path (no rename follow)", async () => {
    const { store } = makeFakeStore(SEED);
    let base = await store.head();
    await store.writeFiles({
      baseSha: base,
      writes: { "Setup-Guide/Windows.md": "# Windows v2\n" },
      deletes: [],
      message: "w2",
      author: { name: "A", email: "a@x" },
    });
    base = await store.head();
    await store.writeFiles({
      baseSha: base,
      writes: { "Home.md": "# Home v2\n" },
      deletes: [],
      message: "h2",
      author: { name: "A", email: "a@x" },
    });
    const log = await store.log({ path: "Setup-Guide/Windows.md" });
    expect(log.map((entry) => entry.message)).toEqual(["w2", "Seed wiki"]);
  });
});
