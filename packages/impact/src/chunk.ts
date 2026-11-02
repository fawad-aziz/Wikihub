/**
 * Heading-based chunking (M25). Pure: operates on body text only.
 */
import { extractFrontMatter } from "@wikihub/core";
import type { Chunk } from "./types.js";

const HEADING_RE = /^(#{1,6})\s+(.*)$/;

/** Returns the leading fence character (` or ~) of a line, or null. */
export function fenceChar(line: string): string | null {
  const match = line.match(/^\s*(`{3,}|~{3,})/);
  return match ? match[1]!.charAt(0) : null;
}

/** URL-ish slug for a heading: lowercase, non-alphanumerics to hyphens. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Splits a body into lines, dropping the empty tail line from a trailing newline. */
function bodyLines(body: string): string[] {
  const lines = body.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

/**
 * Chunks a body by ATX headings, skipping headings inside code fences.
 * Content before the first heading forms the top chunk (id "") when it
 * exists; duplicate slugs get -2, -3, ... suffixes. Empty body: no chunks.
 */
export function chunkByHeading(source: string): Chunk[] {
  const { body } = extractFrontMatter(source);
  if (body === "") return [];
  const lines = bodyLines(body);
  if (lines.length === 0) return [];

  const headingLines: number[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ch = fenceChar(line);
    if (ch !== null) {
      if (fence === null) fence = ch;
      else if (fence === ch) fence = null;
      continue;
    }
    if (fence !== null) continue;
    if (HEADING_RE.test(line)) headingLines.push(i);
  }

  const chunks: Chunk[] = [];
  const makeChunk = (start: number, end: number, id: string, heading: string): Chunk => ({
    id,
    heading,
    startLine: start + 1,
    endLine: end + 1,
    text: lines.slice(start, end + 1).join("\n"),
  });

  if (headingLines.length === 0 || headingLines[0]! > 0) {
    const end = headingLines.length === 0 ? lines.length - 1 : headingLines[0]! - 1;
    chunks.push(makeChunk(0, end, "", ""));
  }
  for (let h = 0; h < headingLines.length; h++) {
    const start = headingLines[h]!;
    const end = h + 1 < headingLines.length ? headingLines[h + 1]! - 1 : lines.length - 1;
    const headingText = HEADING_RE.exec(lines[start]!)![2]!.trim();
    let id = slugify(headingText);
    if (id === "") id = "chunk";
    const seen = chunks.filter((c) => c.id === id || c.id.startsWith(`${id}-`)).length;
    if (seen > 0) id = `${id}-${seen + 1}`;
    chunks.push(makeChunk(start, end, id, headingText));
  }
  return chunks;
}

/** Returns the id of the chunk containing the given 1-based body line. */
export function chunkForLine(chunks: Chunk[], line: number): string {
  for (const chunk of chunks) {
    if (line >= chunk.startLine && line <= chunk.endLine) return chunk.id;
  }
  return "";
}
