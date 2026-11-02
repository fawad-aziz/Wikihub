import { describe, it, expect } from "vitest";
import { findCandidates } from "../src/candidates.js";
import { createSqliteIndex } from "../src/sqliteIndex.js";
import { analyzePage } from "../src/analyzePage.js";
import type { ImpactIndex } from "../src/types.js";
import { FakeEmbedder } from "./fakeEmbedder.js";

const REPO = "team/wiki-a";
const CHANGED = "Orders-API.md";

const ORDERS = [
  "---",
  "title: Orders API",
  "apis: /v1/orders",
  "---",
  "# Orders API",
  "",
  "The `GET /v1/orders/{id}` endpoint honors `orders.batch.size`.",
  "",
  "## Errors",
  "",
  "`ERR_SESSION_EXPIRED` aborts the batch.",
  "",
].join("\n");

const BILLING = [
  "---",
  "title: Billing",
  "apis: /v1/orders",
  "---",
  "# Billing",
  "",
  "Billing calls `GET /v1/orders/{id}` and `POST /v1/orders` and reads `orders.batch.size`.",
  "",
  "See the [Orders API](Orders-API.md) page.",
  "",
].join("\n");

const ROLLOUT = [
  "---",
  "title: Rollout",
  "depends_on: Billing",
  "---",
  "# Rollout",
  "",
  "Run `deploy:rollout` before billing changes.",
  "",
  "See the [Billing](Billing.md) page.",
  "",
].join("\n");

const COOKBOOK = "# Cookbook\n\nRecipes for `paella` and `ramen` bowls.\n";
const ZOO = "# Zoo\n\nThe `zoo.gate.code` opens at dawn.\n";

function seedIndex(): ImpactIndex {
  const index = createSqliteIndex(":memory:");
  index.upsertPage(analyzePage(REPO, CHANGED, ORDERS));
  index.upsertPage(analyzePage(REPO, "Billing.md", BILLING));
  index.upsertPage(analyzePage(REPO, "Rollout.md", ROLLOUT));
  index.upsertPage(analyzePage(REPO, "Cookbook.md", COOKBOOK));
  index.upsertPage(analyzePage(REPO, "Zoo.md", ZOO));
  for (let i = 0; i < 8; i++) {
    index.upsertPage(
      analyzePage(REPO, `Filler-${i}.md`, `# Filler ${i}\n\nUnique filler word qword${i} here.\n`),
    );
  }
  return index;
}

const CHANGE = { repo: REPO, path: CHANGED, before: "# Orders API\n\nOld text.\n", after: ORDERS };

describe("findCandidates", () => {
  it("ranks the planted affected pages first and drops unrelated pages", async () => {
    const index = seedIndex();
    const candidates = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    expect(candidates.map((c) => c.page)).toEqual(["Billing.md", "Rollout.md"]);
    expect(candidates[0]!.signals).toEqual(["entity", "front-matter", "graph-1-hop", "search"]);
    expect(candidates[0]!.score).toBeGreaterThan(2);
    expect(candidates[1]!.signals).toEqual(["graph-2-hop"]);
    expect(candidates[1]!.score).toBeCloseTo(0.4);
    for (const filler of ["Cookbook.md", "Zoo.md", "Filler-0.md", "Filler-7.md"]) {
      expect(candidates.some((c) => c.page === filler)).toBe(false);
    }
    index.close();
  });

  it("puts the planted pages in the top 10", async () => {
    const index = seedIndex();
    const candidates = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    const top10 = candidates.slice(0, 10).map((c) => c.page);
    expect(top10).toContain("Billing.md");
    expect(top10).toContain("Rollout.md");
    index.close();
  });

  it("never returns the changed page itself", async () => {
    const index = seedIndex();
    const candidates = await findCandidates(
      { repo: REPO, path: CHANGED, before: "", after: ORDERS + "\n[Self](Orders-API.md)\n" },
      { index, embedder: new FakeEmbedder() },
    );
    expect(candidates.some((c) => c.page === CHANGED)).toBe(false);
    index.close();
  });

  it("is deterministic with the fake embedder", async () => {
    const index = seedIndex();
    const first = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    const second = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    expect(second).toEqual(first);
    index.close();
  });

  it("caps results at the limit (20 by default)", async () => {
    const index = createSqliteIndex(":memory:");
    index.upsertPage(analyzePage(REPO, CHANGED, ORDERS));
    for (let i = 0; i < 25; i++) {
      index.upsertPage(
        analyzePage(REPO, `Share-${i}.md`, `# Share ${i}\n\nUses \`GET /v1/orders/{id}\` too.\n`),
      );
    }
    const candidates = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    expect(candidates).toHaveLength(20);
    const again = await findCandidates(CHANGE, { index, embedder: new FakeEmbedder() });
    expect(again.map((c) => c.page)).toEqual(candidates.map((c) => c.page));
    index.close();
  });
});
