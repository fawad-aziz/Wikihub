import { describe, it, expect } from "vitest";
import { judgeChange, loadJudgePrompt, createMemoryJudgeCache } from "../src/judge.js";
import { createSqliteIndex } from "../src/sqliteIndex.js";
import { analyzePage } from "../src/analyzePage.js";
import type { ImpactIndex } from "../src/types.js";
import type { Change, Candidate } from "../src/candidates.js";
import { FakeLlmClient } from "./fakeLlm.js";

const REPO = "team/wiki-a";
const CHANGED = "Orders-API.md";

const BEFORE = [
  "# Orders API",
  "",
  "The `GET /v1/orders/{id}` endpoint honors `orders.batch.size`.",
  "",
  "## Errors",
  "",
  "`ERR_SESSION_EXPIRED` aborts the batch.",
  "",
].join("\n");

const AFTER = BEFORE.replace(
  "`ERR_SESSION_EXPIRED` aborts the batch.",
  "Sessions expire when the batch budget is exhausted; the client must retry once.",
);

const BILLING = "# Billing\n\nBilling calls `GET /v1/orders/{id}` and reads `orders.batch.size`.\n";
const UNRELATED = "# Zoo\n\nThe `zoo.gate.code` opens at dawn.\n";

function seedIndex(): ImpactIndex {
  const index = createSqliteIndex(":memory:");
  index.upsertPage(analyzePage(REPO, CHANGED, AFTER));
  index.upsertPage(analyzePage(REPO, "Billing.md", BILLING));
  index.upsertPage(analyzePage(REPO, "Zoo.md", UNRELATED));
  return index;
}

const CHANGE: Change = { repo: REPO, path: CHANGED, before: BEFORE, after: AFTER };
const CANDIDATES: Candidate[] = [
  { page: "Billing.md", signals: ["entity"], score: 1 },
  { page: "Zoo.md", signals: ["search"], score: 0.1 },
];

function verdictJson(
  quote: string,
  affected = true,
  confidence = 0.9,
  reason = "related change",
): string {
  return JSON.stringify({ affected, reason, quote, confidence });
}

describe("judgeChange", () => {
  it("makes zero model calls for a typo-sized diff", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    const result = await judgeChange(
      { repo: REPO, path: CHANGED, before: BEFORE, after: BEFORE.replace("honors", "hones") },
      CANDIDATES,
      { client, index },
    );
    expect(result.trivial).toBe(true);
    expect(result.modelCalls).toBe(0);
    expect(client.calls).toHaveLength(0);
    expect(result.verdicts).toEqual([]);
    index.close();
  });

  it("keeps verdicts whose quote is evidence in the candidate", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    client.enqueue(verdictJson("`GET /v1/orders/{id}`"));
    client.enqueue(verdictJson("", false, 0.2, "no relation"));
    const result = await judgeChange(CHANGE, CANDIDATES, { client, index });
    expect(result.trivial).toBe(false);
    expect(result.modelCalls).toBe(2);
    expect(result.verdicts.map((v) => v.page)).toEqual(["Billing.md", "Zoo.md"]);
    expect(result.verdicts[0]!.affected).toBe(true);
    expect(result.verdicts[0]!.quote).toBe("`GET /v1/orders/{id}`");
    expect(result.verdicts[1]!.affected).toBe(false);
    index.close();
  });

  it("retries invalid JSON once, then records an error item", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    client.enqueue("sorry, I cannot answer in JSON");
    client.enqueue("still not JSON");
    client.enqueue(verdictJson("`zoo.gate.code`"));
    const result = await judgeChange(CHANGE, CANDIDATES, { client, index });
    expect(result.modelCalls).toBe(3);
    expect(result.errors).toEqual([{ page: "Billing.md", error: "invalid JSON after 1 retry" }]);
    expect(result.verdicts.map((v) => v.page)).toEqual(["Zoo.md"]);
    index.close();
  });

  it("recovers when the retry returns valid JSON", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    client.enqueue("{nope");
    client.enqueue(verdictJson("reads `orders.batch.size`"));
    client.enqueue(verdictJson("", false, 0.2));
    const result = await judgeChange(CHANGE, CANDIDATES, { client, index });
    expect(result.modelCalls).toBe(3);
    expect(result.errors).toEqual([]);
    expect(result.verdicts.map((v) => v.page)).toEqual(["Billing.md", "Zoo.md"]);
    expect(result.verdicts[0]!.affected).toBe(true);
    index.close();
  });

  it("discards an answer whose quote is not in the candidate page", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    client.enqueue(verdictJson("a passage that appears nowhere"));
    client.enqueue(verdictJson("`zoo.gate.code`"));
    const result = await judgeChange(CHANGE, CANDIDATES, { client, index });
    expect(result.errors).toEqual([]);
    expect(result.modelCalls).toBe(2);
    expect(result.verdicts.map((v) => v.page)).toEqual(["Zoo.md"]);
    index.close();
  });

  it("makes zero model calls on a repeat run with the same cache", async () => {
    const index = seedIndex();
    const cache = createMemoryJudgeCache();
    const first = new FakeLlmClient();
    first.enqueue(verdictJson("`GET /v1/orders/{id}`"));
    first.enqueue(verdictJson("", false, 0.2));
    const run1 = await judgeChange(CHANGE, CANDIDATES, { client: first, index, cache });
    expect(run1.modelCalls).toBe(2);

    const second = new FakeLlmClient();
    const run2 = await judgeChange(CHANGE, CANDIDATES, { client: second, index, cache });
    expect(run2.modelCalls).toBe(0);
    expect(second.calls).toHaveLength(0);
    expect(run2.verdicts).toEqual(run1.verdicts);
    index.close();
  });

  it("judges at most the budget of candidates per change", async () => {
    const index = createSqliteIndex(":memory:");
    index.upsertPage(analyzePage(REPO, CHANGED, AFTER));
    const candidates: Candidate[] = [];
    for (let i = 0; i < 5; i++) {
      const path = `Page-${i}.md`;
      index.upsertPage(
        analyzePage(REPO, path, `# Page ${i}\n\nMentions \`GET /v1/orders/{id}\` number ${i}.\n`),
      );
      candidates.push({ page: path, signals: ["entity"], score: 1 });
    }
    const client = new FakeLlmClient();
    client.enqueue(verdictJson("number 0"));
    client.enqueue(verdictJson("number 1"));
    const result = await judgeChange(CHANGE, candidates, { client, index, budget: 2 });
    expect(result.modelCalls).toBe(2);
    expect(result.verdicts.map((v) => v.page)).toEqual(["Page-0.md", "Page-1.md"]);
    index.close();
  });

  it("sends only the changed page and the candidate, not other pages", async () => {
    const index = seedIndex();
    const client = new FakeLlmClient();
    client.enqueue(verdictJson("`GET /v1/orders/{id}`"));
    client.enqueue(verdictJson("", false, 0.2));
    await judgeChange(CHANGE, CANDIDATES, { client, index });
    const system = client.calls[0]![0]!;
    const user = client.calls[0]![1]!;
    expect(system).toContain("judge");
    expect(user).toContain("Orders API");
    expect(user).toContain("Billing");
    expect(user).not.toContain("zoo.gate.code");
    index.close();
  });

  it("loads the versioned prompt file", async () => {
    const prompt = await loadJudgePrompt();
    expect(prompt).toContain("v1");
    expect(prompt).toContain("JSON");
  });
});
