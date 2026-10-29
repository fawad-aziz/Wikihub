import {
  buildTree,
  findPage,
  notFound,
  normalizeWikiPath,
  parseOrder,
  serializeOrder,
  resolveRefPath,
  type PageNode,
} from "@wikihub/core";
import type { Author, WikiStore } from "@wikihub/storage";

/** Commit author for CLI writes (env-overridable, PRD section 6). */
export function defaultAuthor(env: NodeJS.ProcessEnv = process.env): Author {
  return {
    name: env.WIKIHUB_AUTHOR_NAME ?? "Wikihub",
    email: env.WIKIHUB_AUTHOR_EMAIL ?? "wikihub@localhost",
  };
}

/** An in-memory snapshot of every file in the wiki (wikis are small). */
export interface WikiMeta {
  /** Page path (wiki-relative, without `.md`) -> markdown content. */
  pages: Record<string, string>;
  /** Directory ("" = root) -> parsed `.order` entries. */
  orders: Record<string, string[]>;
  /** Attachment file paths (with the `.attachments/` prefix). */
  attachments: string[];
  /** Content of redirects.json: pageId -> new path. */
  redirects: Record<string, string>;
  /** Content of wikihub.config.json, or null when absent. */
  config: Record<string, unknown> | null;
  /** Raw .mailmap content, or null when absent. */
  mailmap: string | null;
}

/** Reads every file of the wiki at HEAD into memory. */
export async function readWikiMeta(store: WikiStore): Promise<WikiMeta> {
  const meta: WikiMeta = {
    pages: {},
    orders: {},
    attachments: [],
    redirects: {},
    config: null,
    mailmap: null,
  };
  const files = await store.listFiles();
  for (const file of files) {
    const { content } = await store.readFile(file);
    if (file === "redirects.json") meta.redirects = JSON.parse(content) as Record<string, string>;
    else if (file === "wikihub.config.json")
      meta.config = JSON.parse(content) as Record<string, unknown>;
    else if (file === ".mailmap") meta.mailmap = content;
    else if (file.endsWith(".order"))
      meta.orders[file.slice(0, -".order".length).replace(/\/$/, "")] = parseOrder(content);
    else if (file.startsWith(".attachments/")) meta.attachments.push(file);
    else if (file.endsWith(".md")) meta.pages[file.slice(0, -3)] = content;
  }
  return meta;
}

/** Builds the page tree from a WikiMeta snapshot. */
export function treeOf(meta: WikiMeta): PageNode[] {
  const rawOrders: Record<string, string> = {};
  for (const [dir, names] of Object.entries(meta.orders)) rawOrders[dir] = serializeOrder(names);
  return buildTree(
    Object.keys(meta.pages).map((p) => `${p}.md`),
    rawOrders,
  );
}

/** Finds a node whose decoded title matches, searching recursively. */
export function findTitle(nodes: PageNode[], title: string): PageNode | null {
  for (const node of nodes) {
    if (node.title === title) return node;
    const hit = findTitle(node.children, title);
    if (hit) return hit;
  }
  return null;
}

/**
 * Resolves a user reference (page path, page title, pageId, or ADO deep
 * link with `?pageId=`) to a page path (without `.md`) within one snapshot.
 * Throws not_found when unresolvable.
 */
export function resolveRefInMeta(meta: WikiMeta, ref: string): string {
  const tree = treeOf(meta);
  try {
    const asPath = normalizeWikiPath(ref.replace(/\.md$/, ""));
    const byPath = findPage(tree, asPath);
    if (byPath) return byPath.path;
  } catch {
    // Not a wiki path; try the other forms below.
  }
  const idMatch = ref.match(/[?&]pageId=(\d+)/);
  const id = idMatch !== null ? idMatch[1]! : /^\d+$/.test(ref.trim()) ? ref.trim() : null;
  if (id !== null) {
    const mapped = meta.redirects[id];
    if (mapped !== undefined) {
      const target = resolveRefPath(mapped);
      if (target !== null) {
        const byTarget = findPage(tree, target);
        if (byTarget) return byTarget.path;
      }
    }
    throw notFound(ref);
  }
  const byTitle = findTitle(tree, ref);
  if (byTitle) return byTitle.path;
  throw notFound(ref);
}

/** Resolves a user reference against the current HEAD of the store. */
export async function resolvePagePath(store: WikiStore, ref: string): Promise<string> {
  return resolveRefInMeta(await readWikiMeta(store), ref);
}

/** Last path segment of a wiki path. */
export function baseOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

/** Directory part of a wiki path ("" for root-level pages). */
export function dirOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}
