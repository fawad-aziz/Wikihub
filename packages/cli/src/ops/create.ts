import {
  conflict,
  insertIntoOrder,
  invalidTitle,
  notFound,
  resolveRef,
  serializeOrder,
  titleToFileName,
  validateTitle,
} from "@wikihub/core";
import type { Author, WikiStore, WriteResult } from "@wikihub/storage";
import { readWikiMeta, treeOf, type WikiMeta } from "./common.js";

export interface CreateOptions {
  /** Parent page path or title; "" for the wiki root. */
  parent: string;
  title: string;
  content: string;
  /** Insert after this encoded sibling name in the parent .order. */
  after?: string;
  /** Request a pull request instead of a direct commit (FR-25). */
  pr?: boolean;
  message?: string;
  author: Author;
}

export interface CreateResult {
  path: string;
  sha: string;
  commit: string | null;
  pr: WriteResult["pr"];
  /** Set when --pr was requested but the store commits directly. */
  warning?: string;
}

/** Creates a page and updates the parent .order in one commit (FR-04). */
export async function opCreate(store: WikiStore, opts: CreateOptions): Promise<CreateResult> {
  const check = validateTitle(opts.title);
  if (!check.ok) throw invalidTitle(check.reason ?? "unknown");
  const fileBase = titleToFileName(opts.title);
  const meta = await readWikiMeta(store);
  const head = await store.head();
  const parentPath = await resolveParent(meta, opts.parent);
  const pagePath = parentPath === "" ? fileBase : `${parentPath}/${fileBase}`;
  if (meta.pages[pagePath] !== undefined) {
    throw conflict(head, head, { reason: "already_exists", path: pagePath });
  }
  const orderFile = parentPath === "" ? ".order" : `${parentPath}/.order`;
  const nextOrder = insertIntoOrder(meta.orders[parentPath] ?? [], fileBase, opts.after);
  const writes: Record<string, string> = { [`${pagePath}.md`]: opts.content };
  if (nextOrder.length > 0) writes[orderFile] = serializeOrder(nextOrder);
  const message = opts.message ?? `Create page "${opts.title}"`;
  const result = await store.writeFiles({
    baseSha: head,
    writes,
    deletes: [],
    message,
    author: opts.author,
    pr: opts.pr,
  });
  const warning =
    opts.pr && !store.capabilities.pr
      ? "Store does not support PR mode; committed directly."
      : undefined;
  return {
    path: pagePath,
    sha: result.sha,
    commit: result.commit,
    pr: result.pr,
    ...(warning ? { warning } : {}),
  };
}

async function resolveParent(meta: WikiMeta, parent: string): Promise<string> {
  if (parent === "") return "";
  const node = resolveRef(parent, treeOf(meta), meta.redirects);
  if (node === null) throw notFound(parent);
  return node.path;
}
