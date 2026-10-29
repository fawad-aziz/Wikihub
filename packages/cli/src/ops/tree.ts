import { notFound, resolveRef, type PageNode } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { readWikiMeta, treeOf } from "./common.js";

/** A tree node as printed by `wikihub tree`. */
export interface TreeNode {
  path: string | null;
  title: string | null;
  children: TreeNode[];
}

export interface TreeOptions {
  /** Restrict to one subtree (path, title, or pageId). */
  path?: string;
  /** Maximum depth to display (1 = top-level pages only). */
  depth?: number;
}

/** Lists the page tree (PRD section 6). */
export async function opTree(store: WikiStore, opts: TreeOptions): Promise<TreeNode> {
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  if (opts.path === undefined) {
    return { path: null, title: null, children: toNodes(tree, 1, opts.depth) };
  }
  const node = resolveRef(opts.path, tree, meta.redirects);
  if (node === null) throw notFound(opts.path);
  return toNode(node, 1, opts.depth);
}

function toNodes(nodes: PageNode[], level: number, maxDepth: number | undefined): TreeNode[] {
  return maxDepth === undefined || level <= maxDepth
    ? nodes.map((n) => toNode(n, level, maxDepth))
    : [];
}

function toNode(node: PageNode, level: number, maxDepth: number | undefined): TreeNode {
  return {
    path: node.path,
    title: node.title,
    children:
      maxDepth === undefined || level < maxDepth
        ? node.children.map((c) => toNode(c, level + 1, maxDepth))
        : [],
  };
}
