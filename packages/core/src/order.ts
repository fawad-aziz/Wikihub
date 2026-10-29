/**
 * `.order` list helpers (PRD section 4, rules 1 and 2).
 *
 * A directory's `.order` file lists, one per line, the *encoded* base names of
 * the pages in that folder (no `.md`, no directory). Lines are trimmed, blank
 * lines are ignored, and duplicate entries collapse to the first occurrence.
 */

/** Parses raw `.order` text into an ordered list of encoded page names. */
export function parseOrder(raw: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const line of raw.split(/\r\n|\n|\r/)) {
    const name = line.trim();
    if (name === "") continue;
    if (seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  return out;
}

/** Serializes an ordered list back to `.order` text (LF, trailing newline; `""` when empty). */
export function serializeOrder(names: string[]): string {
  if (names.length === 0) return "";
  return names.join("\n") + "\n";
}

/**
 * Inserts a page into an order list. An already-listed name is left unchanged.
 * When `after` names an existing entry the page is placed right after it,
 * otherwise it is appended to the end.
 */
export function insertIntoOrder(order: string[], name: string, after?: string): string[] {
  if (order.includes(name)) return order;
  if (after !== undefined) {
    const idx = order.indexOf(after);
    if (idx !== -1) {
      const copy = order.slice();
      copy.splice(idx + 1, 0, name);
      return copy;
    }
  }
  return [...order, name];
}

/** Removes a page name from an order list (a no-op when absent). */
export function removeFromOrder(order: string[], name: string): string[] {
  return order.filter((n) => n !== name);
}

/** Moves a page to a clamped index (appends it when the name is not present). */
export function moveInOrder(order: string[], name: string, index: number): string[] {
  const without = order.filter((n) => n !== name);
  const clamped = Math.max(0, Math.min(index, without.length));
  const copy = without.slice();
  copy.splice(clamped, 0, name);
  return copy;
}
