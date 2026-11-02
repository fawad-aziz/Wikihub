import { describe, it, expect } from "vitest";
import {
  hashText,
  cosineSimilarity,
  createMemoryEmbeddingCache,
  embedPageChunks,
} from "../src/index.js";
import { createSqliteIndex } from "../src/sqliteIndex.js";
import { analyzePage } from "../src/analyzePage.js";
import { FakeEmbedder } from "./fakeEmbedder.js";

describe("embedding primitives", () => {
  it("hashText is deterministic and distinguishes texts", () => {
    expect(hashText("abc")).toBe(hashText("abc"));
    expect(hashText("abc")).not.toBe(hashText("abd"));
    expect(hashText("abc").length).toBe(64);
  });

  it("cosine similarity is 1 for identical vectors and 0 for orthogonal", () => {
    expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it("the fake embedder is deterministic", async () => {
    const first = await new FakeEmbedder().embed(["alpha beta", "gamma"]);
    const second = await new FakeEmbedder().embed(["alpha beta", "gamma"]);
    expect(second).toEqual(first);
  });
});

describe("chunk embedding cache", () => {
  function seededIndex() {
    const index = createSqliteIndex(":memory:");
    index.upsertPage(
      analyzePage("team/wiki-a", "One.md", "# One\n\n`alpha.beta`\n\n## Two\n`gamma.delta`\n"),
    );
    index.upsertPage(analyzePage("team/wiki-a", "Two.md", "# Two\n\n`zeta.eta`\n"));
    return index;
  }

  it("embeds each chunk once and batches misses into one call", async () => {
    const index = seededIndex();
    const embedder = new FakeEmbedder();
    const cache = createMemoryEmbeddingCache();
    const first = await embedPageChunks(index, "team/wiki-a", "One.md", embedder, cache);
    expect(first).toHaveLength(2);
    expect(embedder.calls).toHaveLength(1);
    expect(embedder.calls[0]!).toHaveLength(2);

    const second = await embedPageChunks(index, "team/wiki-a", "One.md", embedder, cache);
    expect(second).toEqual(first);
    expect(embedder.calls).toHaveLength(1);
    index.close();
  });

  it("re-embeds only the chunks that changed", async () => {
    const index = seededIndex();
    const embedder = new FakeEmbedder();
    const cache = createMemoryEmbeddingCache();
    await embedPageChunks(index, "team/wiki-a", "One.md", embedder, cache);

    index.upsertPage(
      analyzePage("team/wiki-a", "One.md", "# One\n\n`alpha.beta`\n\n## Two\n`omega.theta`\n"),
    );
    const again = await embedPageChunks(index, "team/wiki-a", "One.md", embedder, cache);
    expect(again).toHaveLength(2);
    expect(embedder.calls).toHaveLength(2);
    expect(embedder.calls[1]!).toHaveLength(1);
    index.close();
  });

  it("shares cache entries across pages", async () => {
    const index = seededIndex();
    const embedder = new FakeEmbedder();
    const cache = createMemoryEmbeddingCache();
    await embedPageChunks(index, "team/wiki-a", "Two.md", embedder, cache);
    expect(embedder.calls[0]!).toHaveLength(1);
    index.close();
  });
});
