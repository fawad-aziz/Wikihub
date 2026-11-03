"use client";

import { useEffect, useState } from "react";
import type { TreeNode } from "@wikihub/cli";
import { Icon } from "./Icon";
import { SearchBox } from "./SearchBox";
import { Sidebar, type ReorderArgs } from "./Sidebar";
import { ThemeToggle } from "./ThemeToggle";

/** localStorage key for the collapsed-navigation choice. */
export const NAV_HIDDEN_STORAGE_KEY = "wikihub.nav-hidden";

interface WikiShellProps {
  tree: TreeNode[];
  currentPath: string | null;
  /** Optional drag-and-drop reorder handler passed through to the Sidebar. */
  onReorder?: (args: ReorderArgs) => void;
  children: React.ReactNode;
}

function readStoredNavHidden(): boolean {
  try {
    return window.localStorage.getItem(NAV_HIDDEN_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

function storeNavHidden(hidden: boolean): void {
  try {
    window.localStorage.setItem(NAV_HIDDEN_STORAGE_KEY, hidden ? "1" : "0");
  } catch {
    // Storage unavailable: the toggle still works for this session.
  }
}

/** Page frame: header, sidebar tree, and the main content column (FR-01). */
export function WikiShell({ tree, currentPath, onReorder, children }: WikiShellProps) {
  const [navHidden, setNavHidden] = useState(false);
  // Applied only after the stored choice is read, to avoid an SSR mismatch.
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    setNavHidden(readStoredNavHidden());
    setRestored(true);
  }, []);

  const toggleNav = () => {
    const next = !navHidden;
    setNavHidden(next);
    storeNavHidden(next);
  };

  const hidden = restored && navHidden;
  return (
    <div className={"app" + (hidden ? " app--sidebar-closed" : "")}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="header">
        <button
          type="button"
          className="btn btn--quiet btn--icon"
          aria-label={navHidden ? "Show page navigation" : "Hide page navigation"}
          aria-expanded={!navHidden}
          aria-controls="wikihub-sidebar"
          onClick={toggleNav}
        >
          <Icon name="sidebar" />
        </button>
        <a className="brand" href="/">
          <span className="brand__mark">W</span>
          Wikihub
        </a>
        <div className="header__spacer" />
        <SearchBox />
        <ThemeToggle />
      </header>
      <div className="app__body">
        <Sidebar tree={tree} currentPath={currentPath} onReorder={onReorder} hidden={hidden} />
        <main id="main-content" className="main">
          {children}
        </main>
      </div>
    </div>
  );
}
