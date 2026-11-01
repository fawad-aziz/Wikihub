"use client";

import { useEffect, useState } from "react";
import type { TreeNode } from "@wikihub/cli";
import { SearchBox } from "./SearchBox";
import { Sidebar, type ReorderArgs } from "./Sidebar";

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
    <div className={"wikihub-layout" + (hidden ? " wikihub-layout-nav-hidden" : "")}>
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="wikihub-header">
        <a href="/" className="wikihub-logo">
          Wikihub
        </a>
        <button
          type="button"
          className="wikihub-nav-toggle"
          aria-label={navHidden ? "Show page navigation" : "Hide page navigation"}
          aria-expanded={!navHidden}
          aria-controls="wikihub-sidebar"
          onClick={toggleNav}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 16 16"
            width="16"
            height="16"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
          >
            <rect x="1.75" y="2.75" width="12.5" height="10.5" rx="2" />
            <line x1="6.5" y1="2.75" x2="6.5" y2="13.25" />
          </svg>
        </button>
        <SearchBox />
      </header>
      <div className="wikihub-body">
        <Sidebar tree={tree} currentPath={currentPath} onReorder={onReorder} hidden={hidden} />
        <main id="main-content" className="wikihub-main">
          {children}
        </main>
      </div>
    </div>
  );
}
