import type { TreeNode } from "@wikihub/cli";
import { SearchBox } from "./SearchBox";
import { Sidebar, type ReorderArgs } from "./Sidebar";

interface WikiShellProps {
  tree: TreeNode[];
  currentPath: string | null;
  /** Optional drag-and-drop reorder handler passed through to the Sidebar. */
  onReorder?: (args: ReorderArgs) => void;
  children: React.ReactNode;
}

/** Page frame: header, sidebar tree, and the main content column (FR-01). */
export function WikiShell({ tree, currentPath, onReorder, children }: WikiShellProps) {
  return (
    <div className="wikihub-layout">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="wikihub-header">
        <a href="/" className="wikihub-logo">
          Wikihub
        </a>
        <SearchBox />
      </header>
      <div className="wikihub-body">
        <Sidebar tree={tree} currentPath={currentPath} onReorder={onReorder} />
        <main id="main-content" className="wikihub-main">
          {children}
        </main>
      </div>
    </div>
  );
}
