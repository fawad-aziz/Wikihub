import {
  extractLinks,
  fileNameToTitle,
  removeFromOrder,
  resolveWikiTarget,
  serializeOrder,
} from "@wikihub/core";
import type { Author, WikiStore, WriteResult } from "@wikihub/storage";
import { baseOf, dirOf, readWikiMeta, resolveRefInMeta, type WikiMeta } from "./common.js";

export interface DeleteOptions {
  /** Page path, title, or pageId to delete. */
  ref: string;
  message?: string;
  author: Author;
}

export interface DeleteResult {
  deleted: string;
  /** Sub-pages removed together with the page. */
  children: string[];
  sha: string;
  commit: string | null;
  pr: WriteResult["pr"];
}

/** Deletes a page and all of its sub-pages in one commit, updating the
 *  parent .order (FR-07). */
export async function opDelete(store: WikiStore, opts: DeleteOptions): Promise<DeleteResult> {
  const meta = await readWikiMeta(store);
  const head = await store.head();
  const from = resolveRefInMeta(meta, opts.ref);
  const subtree = Object.keys(meta.pages)
    .filter((p) => p === from || p.startsWith(`${from}/`))
    .sort();
  const children = subtree.filter((p) => p !== from);

  const fromDir = dirOf(from);
  const oldBase = baseOf(from);
  const fromOrder = removeFromOrder(meta.orders[fromDir] ?? [], oldBase);
  const orderFile = fromDir === "" ? ".order" : `${fromDir}/.order`;
  const writes: Record<string, string> = {};
  const deletes = subtree.map((p) => `${p}.md`);
  if (meta.orders[from] !== undefined) deletes.push(`${from}/.order`);
  for (const file of orphanedAttachments(meta, subtree)) deletes.push(file);
  const orderText = serializeOrder(fromOrder);
  const currentText =
    meta.orders[fromDir] === undefined ? "" : serializeOrder(meta.orders[fromDir]);
  if (orderText === "") {
    if (currentText !== "") deletes.push(orderFile);
  } else if (orderText !== currentText) {
    writes[orderFile] = orderText;
  }

  const message = opts.message ?? `Delete page "${fileNameToTitle(oldBase)}"`;
  const result = await store.writeFiles({
    baseSha: head,
    writes,
    deletes,
    message,
    author: opts.author,
  });
  return { deleted: from, children, sha: result.sha, commit: result.commit, pr: result.pr };
}

/** Trailing image size spec from the Wikihub image syntax (same as lint). */
const SIZE_SPEC = /\s+=\d+(?:x\d*)?$/;

/** Resolves one page's attachment references to `.attachments/` file paths. */
function attachmentRefs(content: string, dir: string): string[] {
  const out: string[] = [];
  for (const link of extractLinks(content)) {
    if (link.kind === "attachment") {
      out.push(
        `.attachments/${link.href.replace(SIZE_SPEC, "").replace(/^\/?\.attachments\//, "")}`,
      );
      continue;
    }
    const target = resolveWikiTarget(link.href, dir);
    if (target !== null && target.startsWith(".attachments/"))
      out.push(target.replace(SIZE_SPEC, ""));
  }
  return out;
}

/** Attachment files that lose their last reference when the subtree is deleted. */
function orphanedAttachments(meta: WikiMeta, subtree: string[]): string[] {
  const inSubtree = new Set(subtree);
  const fromSubtree = new Set<string>();
  const fromSurvivors = new Set<string>();
  for (const [p, content] of Object.entries(meta.pages)) {
    const target = inSubtree.has(p) ? fromSubtree : fromSurvivors;
    for (const file of attachmentRefs(content, dirOf(p))) target.add(file);
  }
  return meta.attachments.filter((f) => fromSubtree.has(f) && !fromSurvivors.has(f));
}
