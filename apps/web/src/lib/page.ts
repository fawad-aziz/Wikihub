import {
  fileNameToTitle,
  findPage,
  resolveRefPath,
  titleToFileName,
  type PageNode,
} from "@wikihub/core";

/**
 * Web URLs carry the page *title* path, percent-encoded per segment
 * (e.g. /wiki/Setup%20Guide/Windows). Next.js URL-decodes each segment, so a
 * segment arrives as a decoded title. Each segment is matched against the
 * current level of the tree by page name, title, or encoded filename; numeric
 * segments resolve through the redirects table (pageId links).
 */

/** Walks the tree segment by segment (page path, title, or pageId). */
export function walkPath(
  segments: string[],
  root: PageNode[],
  redirects: Record<string, string>,
): PageNode | null {
  let level = root;
  let node: PageNode | null = null;
  for (const raw of segments) {
    const segment = decodeUrlSegment(raw);
    const next = matchSegment(segment, level, root, redirects);
    if (next === null) return null;
    node = next;
    level = next.children;
  }
  return node;
}

/** Matches one URL segment against one level of the tree. */
function matchSegment(
  segment: string,
  level: PageNode[],
  root: PageNode[],
  redirects: Record<string, string>,
): PageNode | null {
  if (/^\d+$/.test(segment)) {
    const mapped = redirects[segment];
    if (mapped === undefined) return null;
    const target = resolveRefPath(mapped);
    return target === null ? null : findPage(root, target);
  }
  for (const child of level) {
    if (child.name === segment || child.title === segment) return child;
  }
  try {
    const fileName = titleToFileName(segment);
    for (const child of level) if (child.name === fileName) return child;
  } catch {
    return null;
  }
  return null;
}

/**
 * The Next.js 14 App Router hands routes raw, still percent-encoded URL
 * segments (the Pages Router decodes them, the App Router does not), so a
 * segment is decoded once back to a title. A bare "%" that fails to decode
 * is kept as-is.
 */
export function decodeUrlSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/** Builds the web URL for a wiki page path (PRD FR-03 deep links). */
export function pageHref(path: string): string {
  const segments = path.split("/").map((segment) => encodeURIComponent(fileNameToTitle(segment)));
  return `/wiki/${segments.join("/")}`;
}

export interface PageSuggestion {
  title: string;
  path: string;
}

/** Case-insensitive title suggestions for 404 pages (FR-03). */
export function suggestTitles(query: string, root: PageNode[], limit = 5): PageSuggestion[] {
  if (query.trim() === "") return [];
  const all: PageNode[] = [];
  const collect = (nodes: PageNode[]): void => {
    for (const node of nodes) {
      all.push(node);
      collect(node.children);
    }
  };
  collect(root);
  const q = query.toLowerCase();
  const exact: PageNode[] = [];
  const prefix: PageNode[] = [];
  const partial: PageNode[] = [];
  for (const node of all) {
    const title = node.title.toLowerCase();
    if (title === q) exact.push(node);
    else if (title.startsWith(q)) prefix.push(node);
    else if (title.includes(q)) partial.push(node);
  }
  return [...exact, ...prefix, ...partial]
    .slice(0, limit)
    .map((n) => ({ title: n.title, path: n.path }));
}

/** The page the wiki root should redirect to (first ordered root page). */
export function firstPage(root: PageNode[]): PageNode | null {
  return root[0] ?? null;
}

export interface Crumb {
  title: string;
  path: string;
}

/** The crumb chain from the top-level ancestor to the given page (FR-21). */
export function breadcrumbs(root: PageNode[], path: string): Crumb[] {
  const chain = crumbChain(root, path);
  return (chain ?? []).map((node) => ({ title: node.title, path: node.path }));
}

function crumbChain(level: PageNode[], path: string): PageNode[] | null {
  for (const node of level) {
    if (node.path === path) return [node];
    if (path.startsWith(node.path + "/")) {
      const rest = crumbChain(node.children, path);
      if (rest !== null) return [node, ...rest];
    }
  }
  return null;
}
