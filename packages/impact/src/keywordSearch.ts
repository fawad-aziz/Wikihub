/**
 * Keyword search over page titles and chunk text (M27).
 */
import type { ImpactIndex } from "./types.js";

/**
 * Pages containing any of the terms (case-insensitive substring), ranked by
 * number of distinct terms found; ties break by path.
 */
export function keywordHits(index: ImpactIndex, repo: string, terms: string[]): string[] {
  const wanted = [...new Set(terms.map((t) => t.toLowerCase()))].filter((t) => t !== "");
  const scored: Array<[string, number]> = [];
  for (const path of index.listPages(repo)) {
    const page = index.getPage(repo, path);
    if (page === null) continue;
    const haystack = [page.title, ...page.chunks.map((c) => c.text)].join("\n").toLowerCase();
    let count = 0;
    for (const term of wanted) {
      if (haystack.includes(term)) count += 1;
    }
    if (count > 0) scored.push([path, count]);
  }
  scored.sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  return scored.map(([path]) => path);
}
