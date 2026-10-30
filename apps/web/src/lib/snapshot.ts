// M23: memoised wiki snapshot (meta + tree) per HEAD SHA. A page request
// otherwise runs readWikiMeta and treeOf twice (metadata + page); at NF-07
// scale that is two full reads of every file per request. Follows the M15
// search-index pattern: keyed on the store HEAD, rebuilt when HEAD moves,
// cleared by the M22 webhook.
import { readWikiMeta, treeOf, type WikiMeta } from "@wikihub/cli";
import type { PageNode } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";

interface Snapshot {
  meta: WikiMeta;
  tree: PageNode[];
}

let cachedSha: string | null = null;
let cachedSnapshot: Snapshot | null = null;

/** The wiki snapshot at current HEAD, rebuilding only when HEAD moves. */
export async function getSnapshot(store: WikiStore): Promise<Snapshot> {
  const sha = await store.head();
  if (cachedSnapshot !== null && cachedSha === sha) return cachedSnapshot;
  const meta = await readWikiMeta(store);
  cachedSha = sha;
  cachedSnapshot = { meta, tree: treeOf(meta) };
  return cachedSnapshot;
}

/** Drops the cached snapshot so the next read rebuilds at the new HEAD. */
export function clearSnapshot(): void {
  cachedSha = null;
  cachedSnapshot = null;
}
