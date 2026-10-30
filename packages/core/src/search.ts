// M15: a pure in-process search index over wiki titles and content (FR-11).
// No I/O: the caller builds the page snapshot (CLI op, web lib) and the index
// is rebuilt per commit SHA. Also builds the outbound link index that M17
// reuses for backlinks.
import { extractLinks, resolveWikiTarget } from "./links.js";

export interface SearchPage {
  /** Wiki-relative page path without `.md` (encoded form). */
  path: string;
  /** Decoded page title. */
  title: string;
  /** Markdown content. */
  content: string;
}

export interface SearchResult {
  path: string;
  title: string;
  /** True when every query token occurs in the title. */
  titleMatch: boolean;
  /** HTML snippet with every matched token wrapped in <mark>. */
  snippet: string;
}

export interface SearchIndex {
  search(query: string, limit?: number): SearchResult[];
  /** Page path -> sorted unique page paths it links to (existing pages only). */
  linkIndex(): Record<string, string[]>;
}

interface IndexedPage extends SearchPage {
  titleLower: string;
  contentLower: string;
  score: number;
  titleMatch: boolean;
}

const DEFAULT_LIMIT = 10;
const SNIPPET_RADIUS = 40;
const SNIPPET_AHEAD = 80;

function tokensOf(query: string): string[] {
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t !== "");
}

function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let from = 0;
  while ((from = haystack.indexOf(needle, from)) !== -1) {
    count += 1;
    from += needle.length;
  }
  return count;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Escapes HTML and wraps every occurrence of any token in <mark>. */
export function highlight(text: string, tokens: string[]): string {
  const escaped = escapeHtml(text);
  const uniq = [...new Set(tokens)].sort((a, b) => b.length - a.length);
  if (uniq.length === 0) return escaped;
  const pattern = new RegExp(uniq.map(escapeRegex).join("|"), "gi");
  return escaped.replace(pattern, (match) => `<mark>${match}</mark>`);
}

/** A ~120-character window around the first token, as highlighted HTML. */
function bodySnippet(content: string, contentLower: string, tokens: string[]): string {
  const idx = contentLower.indexOf(tokens[0]!);
  const start = Math.max(0, idx - SNIPPET_RADIUS);
  const end = Math.min(content.length, idx + SNIPPET_AHEAD);
  const windowText = content.slice(start, end).replace(/\s+/g, " ").trim();
  return highlight(windowText, tokens);
}

/**
 * Builds the index. Search semantics: a page matches when every query token
 * occurs somewhere in the page (title or content); a title match means every
 * token occurs in the title. Title matches are always ranked above body
 * matches; ties break by occurrence count, then page path.
 */
export function buildSearchIndex(pages: SearchPage[]): SearchIndex {
  const known = new Set(pages.map((p) => p.path));
  const indexed: IndexedPage[] = pages.map((page) => ({
    ...page,
    titleLower: page.title.toLowerCase(),
    contentLower: page.content.toLowerCase(),
    score: 0,
    titleMatch: false,
  }));

  function search(query: string, limit = DEFAULT_LIMIT): SearchResult[] {
    const tokens = tokensOf(query);
    if (tokens.length === 0) return [];
    const hits: IndexedPage[] = [];
    for (const page of indexed) {
      const titleMatch = tokens.every((t) => page.titleLower.includes(t));
      const pageMatch = tokens.every(
        (t) => page.titleLower.includes(t) || page.contentLower.includes(t),
      );
      if (!pageMatch) continue;
      const occurrences =
        tokens.reduce((sum, t) => sum + countOccurrences(page.contentLower, t), 0) +
        tokens.reduce((sum, t) => sum + countOccurrences(page.titleLower, t), 0);
      hits.push({
        ...page,
        titleMatch,
        score: (titleMatch ? 1000 : 0) + occurrences,
      });
    }
    hits.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.path < b.path ? -1 : 1));
    return hits.slice(0, limit).map((page) => ({
      path: page.path,
      title: page.title,
      titleMatch: page.titleMatch,
      snippet:
        page.titleMatch && !page.contentLower.includes(tokens[0]!)
          ? highlight(page.title, tokens)
          : bodyMatch(page, tokens)
            ? bodySnippet(page.content, page.contentLower, tokens)
            : highlight(page.title, tokens),
    }));
  }

  function bodyMatch(page: IndexedPage, tokens: string[]): boolean {
    return tokens.every((t) => page.contentLower.includes(t));
  }

  function linkIndex(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const page of pages) {
      const dir = page.path.includes("/") ? page.path.slice(0, page.path.lastIndexOf("/")) : "";
      const targets = new Set<string>();
      for (const link of extractLinks(page.content)) {
        const target = resolveWikiTarget(link.href, dir);
        if (target !== null && known.has(target)) targets.add(target);
      }
      out[page.path] = [...targets].sort();
    }
    return out;
  }

  return { search, linkIndex };
}
