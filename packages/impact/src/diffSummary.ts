/**
 * Diff summary for a page change (M28, IA-04). Splits before/after by
 * heading and classifies the sections; trivial (typo-sized or
 * whitespace-only) diffs skip the judge entirely.
 */
import { chunkByHeading } from "./chunk.js";
import { hashText } from "./embedding.js";

/** Max edited characters for a diff to still count as typo-sized. */
export const TRIVIAL_CHAR_BUDGET = 32;

export interface DiffSummary {
  /** Headings present in both versions whose text changed. */
  changedSections: string[];
  /** Headings only in the new version ("" for the top chunk). */
  addedSections: string[];
  /** Headings only in the old version. */
  removedSections: string[];
  /** Estimated inserted + deleted characters across all sections. */
  changedChars: number;
  /** No change, whitespace-only, or typo-sized: skip the judge (IA-04). */
  trivial: boolean;
  /** Hash of before + after; part of the judge cache key (IA-05). */
  hash: string;
}

/** Estimated edit size: characters outside the common prefix and suffix. */
function tailDiff(a: string, b: string): number {
  const minLen = Math.min(a.length, b.length);
  let start = 0;
  while (start < minLen && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return endA - start + (endB - start);
}

function isWhitespaceOnly(a: string, b: string): boolean {
  return a.replace(/\s+/g, "") === b.replace(/\s+/g, "");
}

/** Classifies how `after` differs from `before`, section by section. */
export function diffSummary(before: string, after: string): DiffSummary {
  const beforeChunks = new Map(chunkByHeading(before).map((c) => [c.id, c]));
  const afterChunks = new Map(chunkByHeading(after).map((c) => [c.id, c]));
  const changedSections: string[] = [];
  const addedSections: string[] = [];
  const removedSections: string[] = [];
  let changedChars = 0;
  let whitespaceOnly = true;

  for (const chunk of chunkByHeading(after)) {
    const prev = beforeChunks.get(chunk.id);
    if (prev === undefined) {
      addedSections.push(chunk.heading);
      changedChars += chunk.text.length;
      continue;
    }
    if (prev.text === chunk.text) continue;
    changedSections.push(chunk.heading);
    changedChars += tailDiff(prev.text, chunk.text);
    if (!isWhitespaceOnly(prev.text, chunk.text)) whitespaceOnly = false;
  }
  for (const chunk of chunkByHeading(before)) {
    if (!afterChunks.has(chunk.id)) {
      removedSections.push(chunk.heading);
      changedChars += chunk.text.length;
    }
  }

  const trivial =
    addedSections.length === 0 &&
    removedSections.length === 0 &&
    (changedSections.length === 0 || whitespaceOnly || changedChars <= TRIVIAL_CHAR_BUDGET);

  return {
    changedSections,
    addedSections,
    removedSections,
    changedChars,
    trivial,
    hash: hashText(`${before}\u0000${after}`),
  };
}
