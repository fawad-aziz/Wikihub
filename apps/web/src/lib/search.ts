// M15: in-process search index for the web app (FR-11). The index is cached
// per commit SHA and rebuilt automatically when HEAD moves, so a new commit
// changes the results without restarting the server.
import { baseOf, readWikiMeta } from "@wikihub/cli";
import {
  buildSearchIndex,
  fileNameToTitle,
  type SearchIndex,
  type SearchResult,
} from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";

let cachedSha: string | null = null;
let cachedIndex: SearchIndex | null = null;

/** Returns the search index for the current HEAD, rebuilding when it moves. */
export async function getSearchIndex(store: WikiStore): Promise<SearchIndex> {
  const sha = await store.head();
  if (cachedIndex !== null && cachedSha === sha) return cachedIndex;
  const meta = await readWikiMeta(store);
  const pages = Object.entries(meta.pages).map(([path, content]) => ({
    path,
    title: fileNameToTitle(baseOf(path)),
    content,
  }));
  cachedSha = sha;
  cachedIndex = buildSearchIndex(pages);
  return cachedIndex;
}

/** Drops the cached index so the next search rebuilds at the new HEAD (M22 webhook). */
export function clearSearchIndex(): void {
  cachedSha = null;
  cachedIndex = null;
}

/** Searches the wiki at HEAD (FR-11). */
export async function searchWiki(
  store: WikiStore,
  query: string,
  limit = 10,
): Promise<SearchResult[]> {
  return (await getSearchIndex(store)).search(query, limit);
}
