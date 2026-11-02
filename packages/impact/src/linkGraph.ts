/**
 * Wiki link graph (M25): outgoing/incoming page links. Pure: takes pages,
 * returns a graph. Only relative and wiki-absolute links to known pages
 * count; self links, attachments, external and missing targets are dropped.
 *
 * Assumption (docs/progress.md): an extensionless target that does not match
 * a known page resolves to `<target>.md` when that page exists.
 */
import { extractFrontMatter, extractLinks, joinPaths } from "@wikihub/core";
import type { WikiPage } from "./types.js";

export interface LinkGraph {
  /** page path -> sorted array of target page paths. */
  outgoing: Record<string, string[]>;
  /** page path -> sorted array of source page paths. */
  incoming: Record<string, string[]>;
}

function stripFragment(href: string): string {
  const hash = href.indexOf("#");
  return hash === -1 ? href : href.slice(0, hash);
}

function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/** Resolves a link href against the page it appears in; null when unknown. */
export function resolveTarget(
  href: string,
  fromPath: string,
  known: ReadonlySet<string>,
): string | null {
  const target = stripFragment(href.trim());
  if (target === "") return null;
  let resolved: string;
  if (target.startsWith("/")) {
    resolved = target.replace(/^\/wiki\//, "").replace(/^\//, "");
  } else {
    resolved = joinPaths(dirOf(fromPath), target);
  }
  if (known.has(resolved)) return resolved;
  if (!resolved.endsWith(".md") && known.has(`${resolved}.md`)) return `${resolved}.md`;
  return null;
}

/** Builds the outgoing/incoming graph for a set of pages. */
export function buildLinkGraph(pages: WikiPage[]): LinkGraph {
  const known = new Set(pages.map((p) => p.path));
  const outgoing: Record<string, string[]> = {};
  const incoming: Record<string, string[]> = {};
  for (const page of pages) {
    outgoing[page.path] = [];
    incoming[page.path] = [];
  }
  for (const page of pages) {
    const { body } = extractFrontMatter(page.markdown);
    const targets = new Set<string>();
    for (const link of extractLinks(body)) {
      if (link.kind !== "relative" && link.kind !== "wiki-absolute") continue;
      const target = resolveTarget(link.href, page.path, known);
      if (target === null || target === page.path) continue;
      targets.add(target);
    }
    const sorted = [...targets].sort();
    outgoing[page.path] = sorted;
    for (const target of sorted) incoming[target]!.push(page.path);
  }
  for (const path of Object.keys(incoming)) incoming[path]!.sort();
  return { outgoing, incoming };
}
