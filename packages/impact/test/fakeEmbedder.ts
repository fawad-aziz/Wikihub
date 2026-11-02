/**
 * Deterministic fake embedder for tests: word-hash bag-of-words vectors with
 * stopword removal, so semantically similar pages score high and unrelated
 * pages score exactly zero.
 */
import type { Embedder } from "../src/embedding.js";

const STOP = new Set([
  "the",
  "a",
  "an",
  "and",
  "or",
  "of",
  "to",
  "in",
  "on",
  "for",
  "is",
  "are",
  "it",
  "this",
  "that",
  "with",
  "before",
  "after",
  "page",
  "pages",
  "see",
  "run",
  "calls",
  "call",
  "set",
  "use",
  "uses",
  "now",
  "too",
  "only",
  "not",
  "be",
  "at",
  "by",
]);

function vectorize(text: string): number[] {
  const dims = 65536;
  const vector = new Array<number>(dims).fill(0);
  for (const word of text.toLowerCase().match(/[a-z0-9_$]+/g) ?? []) {
    if (STOP.has(word)) continue;
    let hash = 2166136261;
    for (let i = 0; i < word.length; i++) {
      hash ^= word.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    vector[Math.abs(hash) % dims]! += 1;
  }
  const norm = Math.sqrt(vector.reduce((sum, x) => sum + x * x, 0));
  return norm === 0 ? vector : vector.map((x) => x / norm);
}

export class FakeEmbedder implements Embedder {
  /** Every input batch, in call order (for batching/caching assertions). */
  calls: string[][] = [];

  async embed(texts: string[]): Promise<number[][]> {
    this.calls.push([...texts]);
    return texts.map(vectorize);
  }
}
