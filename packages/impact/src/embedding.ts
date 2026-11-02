/**
 * Embedding primitives (M27): the Embedder interface, a chunk-hash cache,
 * text hashing and cosine similarity.
 */
import { createHash } from "node:crypto";

/** Produces embedding vectors for a batch of texts. */
export interface Embedder {
  embed(texts: string[]): Promise<number[][]>;
}

/** Cache keyed by chunk hash so unchanged chunks are embedded once (M27). */
export interface EmbeddingCache {
  get(key: string): number[] | undefined;
  set(key: string, vector: number[]): void;
}

export function createMemoryEmbeddingCache(): EmbeddingCache {
  const map = new Map<string, number[]>();
  return {
    get: (key) => map.get(key),
    set: (key, vector) => void map.set(key, vector),
  };
}

/** SHA-256 hex digest of a text (deterministic chunk/entry hash). */
export function hashText(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i]! * b[i]!;
    normA += a[i]! * a[i]!;
    normB += b[i]! * b[i]!;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
