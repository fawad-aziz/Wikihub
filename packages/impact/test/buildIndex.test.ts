import { describe, expect, it } from "vitest";
import { buildIndex, updateIndex } from "../src/buildIndex.js";
import { createSqliteIndex } from "../src/sqliteIndex.js";
import type { ImpactIndex, Neighbors } from "../src/types.js";
import { FakeStore } from "./fakeStore.js";
import { readFixture } from "./fixtures.js";

const REPO_A = "team/wiki-a";
const REPO_B = "team/wiki-b";

function storeA(): FakeStore {
  const store = new FakeStore();
  store.set("Orders-API.md", readFixture("Orders-API.md"));
  store.set("Deployment.md", readFixture("Deployment.md"));
  store.set("Troubleshooting.md", readFixture("Troubleshooting.md"));
  return store;
}

function snapshot(index: ImpactIndex, repo: string) {
  const pages = index.listPages(repo);
  return {
    pages,
    entities: index.queryEntities(repo),
    neighbors: Object.fromEntries(
      pages.map((path) => [path, index.neighbors(repo, path) as Neighbors]),
    ),
    search: index.search(repo, "batch"),
  };
}

describe("buildIndex", () => {
  it("indexes every wiki page and skips non-page files", async () => {
    const store = storeA();
    store.set(".order", "Orders-API.md\nDeployment.md\nTroubleshooting.md\n");
    store.set(".attachments/pic.png", "binary");
    store.set("README.txt", "not a page");
    const index = createSqliteIndex(":memory:");
    await buildIndex(index, store, REPO_A);
    expect(index.listPages(REPO_A)).toEqual([
      "Deployment.md",
      "Orders-API.md",
      "Troubleshooting.md",
    ]);
    expect(
      index.queryEntities(REPO_A, { value: "GET /v1/orders/{id}" }).map((e) => e.page),
    ).toEqual(["Orders-API.md"]);
    index.close();
  });

  it("drops pages that vanished from the store on rebuild", async () => {
    const store = storeA();
    const index = createSqliteIndex(":memory:");
    await buildIndex(index, store, REPO_A);
    store.delete("Deployment.md");
    await buildIndex(index, store, REPO_A);
    expect(index.listPages(REPO_A)).toEqual(["Orders-API.md", "Troubleshooting.md"]);
    index.close();
  });

  it("gives identical results for a full rebuild and an incremental sequence", async () => {
    const store = storeA();

    const incremental = createSqliteIndex(":memory:");
    await updateIndex(incremental, store, REPO_A, ["Orders-API.md"]);
    await updateIndex(incremental, store, REPO_A, ["Deployment.md"]);
    await updateIndex(incremental, store, REPO_A, ["Troubleshooting.md"]);

    const updated = readFixture("Orders-API.md") + "\nNow `orders.retry.count` too.\n";
    store.set("Orders-API.md", updated);
    store.delete("Deployment.md");
    await updateIndex(incremental, store, REPO_A, ["Orders-API.md", "Deployment.md"]);

    const full = createSqliteIndex(":memory:");
    await buildIndex(full, store, REPO_A);

    expect(snapshot(incremental, REPO_A)).toEqual(snapshot(full, REPO_A));
    expect(incremental.queryEntities(REPO_A, { value: "orders.retry.count" })).toHaveLength(1);
    incremental.close();
    full.close();
  });

  it("removes deleted pages and their links from neighbors", async () => {
    const store = storeA();
    const index = createSqliteIndex(":memory:");
    await buildIndex(index, store, REPO_A);
    expect(index.neighbors(REPO_A, "Deployment.md").incoming).toEqual(["Troubleshooting.md"]);
    await updateIndex(index, store, REPO_A, ["Deployment.md"]);
    store.delete("Deployment.md");
    await updateIndex(index, store, REPO_A, ["Deployment.md"]);
    expect(index.neighbors(REPO_A, "Troubleshooting.md").outgoing).toEqual(["Orders-API.md"]);
    index.close();
  });
});

describe("repo isolation (IA-03)", () => {
  it("a query for repo A never returns a page from repo B", async () => {
    const index = createSqliteIndex(":memory:");
    const repoAStore = storeA();
    const storeB = new FakeStore();
    storeB.set("Secret.md", "# Secret\n\n`ERR_REPO_B` is here.\n");
    await buildIndex(index, repoAStore, REPO_A);
    await buildIndex(index, storeB, REPO_B);

    const entities = index.queryEntities(REPO_A);
    expect(entities.some((e) => e.page === "Secret.md")).toBe(false);
    expect(index.queryEntities(REPO_A, { value: "ERR_REPO_B" })).toEqual([]);
    expect(index.search(REPO_A, "ERR_REPO_B")).toEqual([]);
    expect(index.listPages(REPO_B)).toEqual(["Secret.md"]);
    index.close();
  });
});
