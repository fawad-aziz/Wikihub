/**
 * Derives an ImpactIndex page row from a page source (M26). Pure: no I/O.
 */
import { extractFrontMatter, extractLinks, parseFrontMatter } from "@wikihub/core";
import type { Chunk, IndexPage } from "./types.js";
import { chunkByHeading } from "./chunk.js";
import { extractEntities } from "./extract/index.js";

/** Title: front matter `title`, else the first ATX heading, else the filename. */
export function deriveTitle(markdown: string, path: string): string {
  const { raw, body } = extractFrontMatter(markdown);
  if (raw !== null) {
    const title = parseFrontMatter(raw)?.title;
    if (typeof title === "string" && title.trim() !== "") return title;
  }
  for (const line of body.split(/\r?\n/)) {
    const match = line.match(/^#{1,6}\s+(.*)$/);
    if (match) return match[1]!.trim();
  }
  const base = path.split("/").pop()!;
  return base.replace(/\.md$/, "");
}

/** Internal link hrefs of a page, fragments stripped, deduped and sorted. */
export function internalLinks(markdown: string): string[] {
  const { body } = extractFrontMatter(markdown);
  const out = new Set<string>();
  for (const link of extractLinks(body)) {
    if (link.kind !== "relative" && link.kind !== "wiki-absolute") continue;
    const hash = link.href.indexOf("#");
    const stripped = (hash === -1 ? link.href : link.href.slice(0, hash)).trim();
    if (stripped !== "") out.add(stripped);
  }
  return [...out].sort();
}

/** Computes the full index row for one page. */
export function analyzePage(repo: string, path: string, markdown: string): IndexPage {
  const { raw } = extractFrontMatter(markdown);
  return {
    repo,
    path,
    title: deriveTitle(markdown, path),
    frontmatter: raw === null ? null : parseFrontMatter(raw),
    entities: extractEntities(markdown, path),
    rawLinks: internalLinks(markdown),
    chunks: chunkByHeading(markdown) as Chunk[],
  };
}
