// M15: `wikihub search` - full-text search over titles and content (FR-11).
// Uses the same pure SearchIndex module as the web app.
import { buildSearchIndex, fileNameToTitle, type SearchResult } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { baseOf, readWikiMeta } from "./common.js";

export interface SearchOptions {
  /** One or more whitespace-separated query terms. */
  query: string;
  /** Maximum number of results. Default 10. */
  limit?: number;
}

export interface SearchOpResult {
  query: string;
  results: SearchResult[];
}

/** Searches the wiki at HEAD and returns ranked results. */
export async function opSearch(store: WikiStore, opts: SearchOptions): Promise<SearchOpResult> {
  const meta = await readWikiMeta(store);
  const pages = Object.entries(meta.pages).map(([path, content]) => ({
    path,
    title: fileNameToTitle(baseOf(path)),
    content,
  }));
  const results = buildSearchIndex(pages).search(opts.query, opts.limit);
  return { query: opts.query, results };
}
