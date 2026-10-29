"use client";

import { useState } from "react";
import type { TreeNode } from "@wikihub/cli";
import { pageHref } from "../lib/page";

interface SidebarProps {
  tree: TreeNode[];
  currentPath: string | null;
}

function nodeKey(node: TreeNode): string {
  return node.path ?? node.title ?? "";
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

/** Expandable page tree; branches without the current page start collapsed (FR-01). */
export function Sidebar({ tree, currentPath }: SidebarProps) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() =>
    defaultCollapsed(tree, currentPath),
  );

  const toggle = (key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <nav aria-label="Wiki pages" className="wikihub-sidebar">
      <ul className="wikihub-tree">
        {tree.map((node) => (
          <TreeItem
            key={nodeKey(node)}
            node={node}
            currentPath={currentPath}
            collapsed={collapsed}
            onToggle={toggle}
          />
        ))}
      </ul>
    </nav>
  );
}

interface TreeItemProps {
  node: TreeNode;
  currentPath: string | null;
  collapsed: Set<string>;
  onToggle: (key: string) => void;
}

function TreeItem({ node, currentPath, collapsed, onToggle }: TreeItemProps) {
  const key = nodeKey(node);
  const hasChildren = node.children.length > 0;
  const isCollapsed = collapsed.has(key);
  const isCurrent = currentPath !== null && node.path === currentPath;
  return (
    <li className="wikihub-tree-item">
      <div className="wikihub-tree-row">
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
              currentPath={currentPath}
              collapsed={collapsed}
              onToggle={onToggle}
            />
          ))}
        </ul>
      )}
    </li>
  );
}
