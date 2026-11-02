/**
 * Vector search over page chunks (M27). Chunk vectors are cached by a hash
 * of page + chunk, so unchanged chunks are never re-embedded.
 */
import type { ImpactIndex } from "./types.js";
import type { Chunk } from "./types.js";
import type { Embedder, EmbeddingCache } from "./embedding.js";
import { hashText } from "./embedding.js";

/** Deterministic cache key for one page chunk. */
export function chunkKey(path: string, chunk: Chunk): string {
  return hashText(`${path}\u0000${chunk.heading}\u0000${chunk.text}`);
}

interface KeyedVector {
  key: string;
  vector: number[];
}

/**
 * Embeds the non-empty chunks of one page, serving unchanged chunks from
 * the cache and embedding only the misses (in one batch call).
 */
export async function embedPageChunks(
  index: ImpactIndex,
  repo: string,
  path: string,
  embedder: Embedder,
  cache: EmbeddingCache,
): Promise<KeyedVector[]> {
  const page = index.getPage(repo, path);
  if (page === null) return [];
  const missing: Array<{ key: string; text: string }> = [];
  const ready: KeyedVector[] = [];
  for (const chunk of page.chunks) {
    if (chunk.text.trim() === "") continue;
    const key = chunkKey(path, chunk);
    const hit = cache.get(key);
    if (hit !== undefined) ready.push({ key, vector: hit });
    else missing.push({ key, text: chunk.text });
  }
  if (missing.length > 0) {
    const vectors = await embedder.embed(missing.map((m) => m.text));
    for (let i = 0; i < missing.length; i++) {
      const vector = vectors[i]!;
      cache.set(missing[i]!.key, vector);
      ready.push({ key: missing[i]!.key, vector });
    }
  }
  return ready;
}

/**
 * Pages ranked by best-chunk cosine against the query text. Pages with a
 * score of exactly 0 are dropped. Ties break by path.
 */
export async function vectorHits(
  index: ImpactIndex,
  repo: string,
  query: string,
  embedder: Embedder,
  cache: EmbeddingCache,
): Promise<string[]> {
  const [queryVector] = await embedder.embed([query]);
  if (queryVector === undefined) throw new Error("embedder returned no vector");
  const scored: Array<[string, number]> = [];
  for (const path of index.listPages(repo)) {
    let best = 0;
    for (const { vector } of await embedPageChunks(index, repo, path, embedder, cache)) {
      let dot = 0;
      let norm = 0;
      for (let i = 0; i < vector.length; i++) {
        dot += queryVector[i]! * vector[i]!;
        norm += vector[i]! * vector[i]!;
      }
      if (norm > 0) best = Math.max(best, dot / Math.sqrt(norm));
    }
    if (best > 0) scored.push([path, best]);
  }
  scored.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return scored.map(([path]) => path);
}
