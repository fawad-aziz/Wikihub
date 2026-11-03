"use client";

import { useState } from "react";
import type { TreeNode } from "@wikihub/cli";
import { pageHref } from "../lib/page";
import { Icon } from "./Icon";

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
  /** Path of the row currently highlighted as a drop target. */
  const [dropOn, setDropOn] = useState<string | null>(null);

  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const clearDrag = () => {
    setDrag(null);
    setDropOn(null);
  };

  const handleDrop = (dir: string, siblings: TreeNode[], target: TreeNode): void => {
    if (onReorder === undefined || drag === null || drag.dir !== dir) {
      clearDrag();
      return;
    }
    if (drag.name === baseOfNode(target)) {
      clearDrag();
      return;
    }
    const names = siblings
      .map((sibling) => baseOfNode(sibling))
      .filter((name) => name !== drag.name);
    const index = names.indexOf(baseOfNode(target));
    if (index === -1) {
      clearDrag();
      return;
    }
    names.splice(index, 0, drag.name);
    onReorder({ dir, order: names });
    clearDrag();
  };

  return (
    <nav id="wikihub-sidebar" className="sidebar" aria-label="Pages" hidden={hidden}>
      <div className="sidebar__head">
        <span className="sidebar__title">Pages</span>
        <a className="btn btn--quiet btn--icon" href="/wiki/new" aria-label="New page">
          <Icon name="plus" />
        </a>
      </div>
      <ul className="tree">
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
            drag={drag}
            dropOn={dropOn}
            onDragStartNode={(dir, name) => setDrag({ dir, name })}
            onDragOverNode={(dir, path) => {
              if (drag === null) return;
              setDropOn(drag.dir === dir ? path : null);
            }}
            onDropNode={handleDrop}
            onDragEndNode={clearDrag}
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
  drag: DragState | null;
  dropOn: string | null;
  onDragStartNode: (dir: string, name: string) => void;
  onDragOverNode: (dir: string, path: string) => void;
  onDropNode: (dir: string, siblings: TreeNode[], target: TreeNode) => void;
  onDragEndNode: () => void;
}

function TreeItem({
  node,
  siblings,
  dir,
  currentPath,
  collapsed,
  onToggle,
  reorderable,
  drag,
  dropOn,
  onDragStartNode,
  onDragOverNode,
  onDropNode,
  onDragEndNode,
}: TreeItemProps) {
  const key = nodeKey(node);
  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsed.has(key);
  const isCurrent = currentPath !== null && node.path === currentPath;
  const isDragging = drag !== null && drag.name === baseOfNode(node);
  const rowClass =
    "tree__row" +
    (isCurrent ? " tree__row--current" : "") +
    (isDragging ? " tree__row--dragging" : "") +
    (dropOn === node.path ? " tree__row--drop-before" : "");
  return (
    <li>
      <div
        className={rowClass}
        draggable={reorderable}
        onDragStart={(event) => {
          event.stopPropagation();
          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
          onDragStartNode(dir, baseOfNode(node));
        }}
        onDragOver={(event) => {
          if (!reorderable) return;
          event.preventDefault();
          onDragOverNode(dir, node.path ?? "");
        }}
        onDrop={(event) => {
          event.preventDefault();
          event.stopPropagation();
          onDropNode(dir, siblings, node);
        }}
        onDragEnd={onDragEndNode}
      >
        {hasChildren ? (
          <button
            type="button"
            className="tree__toggle"
            aria-expanded={!isCollapsed}
            aria-label={`${isCollapsed ? "Expand" : "Collapse"} ${node.title}`}
            onClick={() => onToggle(key)}
          >
            <Icon name="chevron" />
          </button>
        ) : (
          <span className="tree__spacer" aria-hidden="true" />
        )}
        <a
          className="tree__link"
          href={pageHref(node.path ?? "")}
          aria-current={isCurrent ? "page" : undefined}
        >
          {node.title}
        </a>
      </div>
      {hasChildren && !isCollapsed && (
        <ul>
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
              drag={drag}
              dropOn={dropOn}
              onDragStartNode={onDragStartNode}
              onDragOverNode={onDragOverNode}
              onDropNode={onDropNode}
              onDragEndNode={onDragEndNode}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
