// M17: backlinks (FR-22) from the link index M15 computes.
import type { WikiStore } from "@wikihub/storage";
import { getSearchIndex } from "./search";

/** Pages that link to `path`, sorted (inverse of the M15 link index). */
export function backlinksFromIndex(linkIndex: Record<string, string[]>, path: string): string[] {
  const out: string[] = [];
  for (const [source, targets] of Object.entries(linkIndex)) {
    if (source !== path && targets.includes(path)) out.push(source);
  }
  return out.sort();
}

/** The pages that link to one page (FR-22). */
export async function pageBacklinks(store: WikiStore, path: string): Promise<string[]> {
  const index = await getSearchIndex(store);
  return backlinksFromIndex(index.linkIndex(), path);
}
