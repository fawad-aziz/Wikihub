// M16: a pure line-oriented diff for the history view (FR-12). No I/O.

export type DiffLineType = "add" | "remove" | "same";

export interface DiffLine {
  type: DiffLineType;
  text: string;
}

/** Splits text into lines, dropping the empty tail from a trailing newline. */
function linesOf(text: string): string[] {
  if (text === "") return [];
  const lines = text.split("\n");
  if (lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/** Longest-common-subsequence length table (bottom-up). */
function lcsTable(a: string[], b: string[]): number[][] {
  const table: number[][] = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      table[i]![j] =
        a[i] === b[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    }
  }
  return table;
}

/** One mismatch block: every removed line first, then every added line. */
function diverge(
  a: string[],
  b: string[],
  table: number[][],
  i: number,
  j: number,
): { lines: DiffLine[]; removed: number; added: number } {
  const removed: string[] = [];
  const added: string[] = [];
  while (i < a.length && j < b.length && a[i] !== b[j]) {
    if (table[i + 1]![j]! >= table[i]![j + 1]!) {
      removed.push(a[i]!);
      i += 1;
    } else {
      added.push(b[j]!);
      j += 1;
    }
  }
  const lines: DiffLine[] = [
    ...removed.map((text): DiffLine => ({ type: "remove", text })),
    ...added.map((text): DiffLine => ({ type: "add", text })),
  ];
  return { lines, removed: removed.length, added: added.length };
}

/** Diffs two texts line by line: added, removed and unchanged lines in order. */
export function lineDiff(oldText: string, newText: string): DiffLine[] {
  const a = linesOf(oldText);
  const b = linesOf(newText);
  const table = lcsTable(a, b);
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push({ type: "same", text: a[i]! });
      i += 1;
      j += 1;
    } else {
      const block = diverge(a, b, table, i, j);
      out.push(...block.lines);
      i += block.removed;
      j += block.added;
    }
  }
  while (i < a.length) {
    out.push({ type: "remove", text: a[i]! });
    i += 1;
  }
  while (j < b.length) {
    out.push({ type: "add", text: b[j]! });
    j += 1;
  }
  return out;
}
