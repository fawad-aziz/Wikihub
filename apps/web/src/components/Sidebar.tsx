"use client";

import { useState } from "react";
import type { TreeNode } from "@wikihub/cli";
import { pageHref } from "../lib/page";

export interface ReorderArgs {
  /** Directory whose siblings are reordered; "" for the wiki root. */
  dir: string;
  /** New sibling order, as encoded page names. */
  order: string[];
}

interface SidebarProps {
  tree: TreeNode[];
  currentPath: string | null;
  /** When set, sibling rows can be reordered by drag and drop (FR-08). */
  onReorder?: (args: ReorderArgs) => void;
  /** When true, the whole navigation panel is hidden. */
  hidden?: boolean;
}

function nodeKey(node: TreeNode): string {
  return node.path ?? node.title ?? "";
}

/** The encoded page name: the last segment of the node's path. */
function baseOfNode(node: TreeNode): string {
  const p = node.path ?? "";
  return p === "" ? "" : p.slice(p.lastIndexOf("/") + 1);
}

function containsPath(node: TreeNode, path: string): boolean {
  if (node.path === path) return true;
  return node.children.some((child) => containsPath(child, path));
}

function defaultCollapsed(tree: TreeNode[], currentPath: string | null): Set<string> {
  const out = new Set<string>();
  if (currentPath === null) return out;
  const visit = (node: TreeNode): void => {
    if (node.children.length === 0) return;
    if (!containsPath(node, currentPath)) out.add(nodeKey(node));
    for (const child of node.children) visit(child);
  };
  for (const node of tree) visit(node);
  return out;
}

interface DragState {
  dir: string;
  name: string;
}

/**
 * Expandable page tree (FR-01). With an onReorder handler, rows in one
 * directory become drag-and-drop reorderable and the new order is reported
 * as encoded page names (FR-08).
 */
export function Sidebar({ tree, currentPath, onReorder, hidden }: SidebarProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    defaultCollapsed(tree, currentPath),
  );
  const [drag, setDrag] = useState<DragState | null>(null);

  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleDrop = (dir: string, siblings: TreeNode[], target: TreeNode): void => {
    if (onReorder === undefined || drag === null || drag.dir !== dir) return;
    if (drag.name === baseOfNode(target)) {
      setDrag(null);
      return;
    }
    const names = siblings
      .map((sibling) => baseOfNode(sibling))
      .filter((name) => name !== drag.name);
    const index = names.indexOf(baseOfNode(target));
    if (index === -1) return;
    names.splice(index, 0, drag.name);
    onReorder({ dir, order: names });
    setDrag(null);
  };

  return (
    <nav id="wikihub-sidebar" aria-label="Wiki pages" className="wikihub-sidebar" hidden={hidden}>
      <ul className="wikihub-tree">
        {tree.map((node) => (
          <TreeItem
            key={nodeKey(node)}
            node={node}
            siblings={tree}
            dir=""
            currentPath={currentPath}
            collapsed={collapsed}
            onToggle={toggle}
            reorderable={onReorder !== undefined}
            onDragStartNode={(dir, name) => setDrag({ dir, name })}
            onDropNode={handleDrop}
          />
        ))}
      </ul>
    </nav>
  );
}

interface TreeItemProps {
  node: TreeNode;
  /** The sibling level this node is rendered from. */
  siblings: TreeNode[];
  /** Path of the parent page ("" for the wiki root). */
  dir: string;
  currentPath: string | null;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
  reorderable: boolean;
  onDragStartNode: (dir: string, name: string) => void;
  onDropNode: (dir: string, siblings: TreeNode[], target: TreeNode) => void;
}

function TreeItem({
  node,
  siblings,
  dir,
  currentPath,
  collapsed,
  onToggle,
  reorderable,
  onDragStartNode,
  onDropNode,
}: TreeItemProps) {
  const key = nodeKey(node);
  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsed.has(key);
  const isCurrent = currentPath !== null && node.path === currentPath;
  return (
    <li className="wikihub-tree-item">
      <div
        className="wikihub-tree-row"
        draggable={reorderable}
        onDragStart={(event) => {
          event.stopPropagation();
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          onDragStartNode(dir, baseOfNode(node));
        }}
        onDragOver={(event) => {
          if (reorderable) event.preventDefault();
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onDropNode(dir, siblings, node);
        }}
      >
        {hasChildren ? (
          <button
            type="button"
            className="wikihub-twisty"
            aria-expanded={!isCollapsed}
            aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.title}`}
            onClick={() => onToggle(key)}
          >
            <span aria-hidden="true">{isCollapsed ? "\u25B8" : "\u25BE"}</span>
          </button>
        ) : (
          <span className="wikihub-twisty-spacer" aria-hidden="true" />
        )}
        <a href={pageHref(node.path ?? "")} aria-current={isCurrent ? "page" : undefined}>
          {node.title}
        </a>
      </div>
      {hasChildren && !isCollapsed && (
        <ul className="wikihub-tree-children">
          {node.children.map((child) => (
            <TreeItem
              key={nodeKey(child)}
              node={child}
              siblings={node.children}
              dir={node.path ?? ""}
              currentPath={currentPath}
              collapsed={collapsed}
              onToggle={onToggle}
              reorderable={reorderable}
              onDragStartNode={onDragStartNode}
              onDropNode={onDropNode}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
