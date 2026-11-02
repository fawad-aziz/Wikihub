/**
 * Full rebuilds and incremental updates of an ImpactIndex from a WikiStore
 * (M26, IA-02). The store is the source of truth; the index mirrors it.
 */
import type { WikiStore } from "@wikihub/storage";
import type { ImpactIndex } from "./types.js";
import { analyzePage } from "./analyzePage.js";

/** True for wiki page files: .md, not an attachment, not a dotfile. */
export function isWikiPage(path: string): boolean {
  if (!path.endsWith(".md")) return false;
  if (path.startsWith(".attachments/") || path.includes("/.attachments/")) return false;
  return !path.split("/").pop()!.startsWith(".");
}

/** Rebuilds the index for one repo from the store (idempotent). */
export async function buildIndex(
  index: ImpactIndex,
  store: WikiStore,
  repo: string,
): Promise<void> {
  const present = (await store.listFiles()).filter(isWikiPage);
  const presentSet = new Set(present);
  for (const path of index.listPages(repo)) {
    if (!presentSet.has(path)) index.removePage(repo, path);
  }
  for (const path of present) {
    const { content } = await store.readFile(path);
    index.upsertPage(analyzePage(repo, path, content));
  }
}

/**
 * Incremental update (webhook path): re-index only the changed paths.
 * Paths no longer present in the store are removed.
 */
export async function updateIndex(
  index: ImpactIndex,
  store: WikiStore,
  repo: string,
  changedPaths: string[],
): Promise<void> {
  const present = new Set((await store.listFiles()).filter(isWikiPage));
  for (const path of changedPaths) {
    if (present.has(path)) {
      const { content } = await store.readFile(path);
      index.upsertPage(analyzePage(repo, path, content));
    } else if (path.endsWith(".md")) {
      index.removePage(repo, path);
    }
  }
}
