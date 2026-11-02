/**
 * Collects code occurrences from a body: inline code spans and trimmed
 * lines of fenced code blocks. Fence-aware, in document order.
 */
import { fenceChar } from "./chunk.js";

export interface CodeOccurrence {
  /** Span content (trimmed), or the trimmed fence line. */
  value: string;
  /** 1-based body line. */
  line: number;
  /** 0-based column of the span within the line (0 for fence lines). */
  index: number;
}

const INLINE_CODE_RE = /`([^`\n]+)`/g;

export function collectCodeOccurrences(body: string): CodeOccurrence[] {
  const lines = body.split(/\r?\n/);
  const out: CodeOccurrence[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ch = fenceChar(line);
    if (ch !== null) {
      if (fence === null) fence = ch;
      else if (fence === ch) fence = null;
      continue;
    }
    if (fence !== null) {
      const trimmed = line.trim();
      if (trimmed.length > 0) out.push({ value: trimmed, line: i + 1, index: 0 });
      continue;
    }
    INLINE_CODE_RE.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = INLINE_CODE_RE.exec(line))) {
      const value = match[1]!.trim();
      if (value.length > 0) out.push({ value, line: i + 1, index: match.index });
    }
  }
  return out;
}
