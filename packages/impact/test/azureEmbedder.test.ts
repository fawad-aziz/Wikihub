import { describe, it, expect, afterEach } from "vitest";
import { AzureOpenAiEmbedder } from "../src/azureEmbedder.js";

function stubFetch(handler: (body: { input: string[] }) => unknown): {
  calls: Array<{ url: string; body: { input: string[] } }>;
  restore: () => void;
} {
  const calls: Array<{ url: string; body: { input: string[] } }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as { input: string[] };
    calls.push({ url: String(input), body });
    return new Response(JSON.stringify({ data: handler(body) }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }) as typeof fetch;
  return {
    calls,
    restore: () => {
      globalThis.fetch = original;
    },
  };
}

describe("AzureOpenAiEmbedder", () => {
  let restore: (() => void) | undefined;
  afterEach(() => restore?.());

  it("sends texts in fixed-size batches, one request per batch", async () => {
    const stub = stubFetch((body) =>
      body.input.map((text) => {
        const num = Number(text.split("-")[1]);
        return { index: num, embedding: [text.length, num] };
      }),
    );
    restore = stub.restore;
    const embedder = new AzureOpenAiEmbedder({
      endpoint: "https://example.openai.azure.com",
      deployment: "text-embedding-3-small",
      apiKey: "key",
      batchSize: 16,
    });
    const texts = Array.from({ length: 40 }, (_, i) => `text-${i}`);
    const vectors = await embedder.embed(texts);
    expect(vectors).toHaveLength(40);
    expect(vectors[37]!).toEqual([7, 37]);
    expect(stub.calls.map((c) => c.body.input.length)).toEqual([16, 16, 8]);
  });

  it("orders results by the response index, not arrival order", async () => {
    const stub = stubFetch((body) =>
      [...body.input.keys()].reverse().map((i) => ({ index: i, embedding: [i] })),
    );
    restore = stub.restore;
    const embedder = new AzureOpenAiEmbedder({
      endpoint: "https://example.openai.azure.com",
      deployment: "d",
      apiKey: "k",
    });
    const vectors = await embedder.embed(["a", "b", "c"]);
    expect(vectors).toEqual([[0], [1], [2]]);
  });

  it("targets the deployment endpoint and reports HTTP failures", async () => {
    const seen: string[] = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL) => {
      seen.push(String(input));
      return new Response("boom", { status: 500 });
    }) as typeof fetch;
    const embedder = new AzureOpenAiEmbedder({
      endpoint: "https://res.openai.azure.com/",
      deployment: "embed",
      apiKey: "k",
      apiVersion: "2024-10-21",
    });
    await expect(embedder.embed(["x"])).rejects.toThrow("HTTP 500");
    globalThis.fetch = original;
    expect(seen[0]).toBe(
      "https://res.openai.azure.com/openai/deployments/embed/embeddings?api-version=2024-10-21",
    );
  });
});
