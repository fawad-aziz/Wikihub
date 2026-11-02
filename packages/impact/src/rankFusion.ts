/**
 * Reciprocal rank fusion (M27): merges ranked lists into one score per page.
 */

/** Fuses ranked page lists; score(page) = sum over lists of 1/(k + rank). */
export function rrfFuse(ranked: string[][], k = 60): Map<string, number> {
  const out = new Map<string, number>();
  for (const list of ranked) {
    list.forEach((page, rank) => {
      out.set(page, (out.get(page) ?? 0) + 1 / (k + rank + 1));
    });
  }
  return out;
}
