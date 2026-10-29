import { findPage, type PageNode } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { readWikiMeta, resolveRefInMeta, treeOf } from "./common.js";

/** The result of `wikihub read` (PRD section 6). */
export interface PageRead {
  path: string;
  title: string;
  content: string;
  /** Git blob SHA of the page file (pass back as --if-sha for updates). */
  sha: string;
  children: PageNode[];
}

/** Reads one page by path, title, or pageId (PRD FR-03). */
export async function opRead(store: WikiStore, ref: string): Promise<PageRead> {
  const meta = await readWikiMeta(store);
  const path = resolveRefInMeta(meta, ref);
  const { content, sha } = await store.readFile(`${path}.md`);
  const node = findPage(treeOf(meta), path);
  return {
    path,
    title: node ? node.title : path,
    content,
    sha,
    children: node ? node.children : [],
  };
}
