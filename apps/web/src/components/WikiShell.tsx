import type { TreeNode } from "@wikihub/cli";
import { Sidebar } from "./Sidebar";

interface WikiShellProps {
  tree: TreeNode[];
  currentPath: string | null;
  children: React.ReactNode;
}

/** Page frame: header, sidebar tree, and the main content column (FR-01). */
export function WikiShell({ tree, currentPath, children }: WikiShellProps) {
  return (
    <div className="wikihub-layout">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
      <header className="wikihub-header">
        <a href="/" className="wikihub-logo">
          Wikihub
        </a>
      </header>
      <div className="wikihub-body">
        <Sidebar tree={tree} currentPath={currentPath} />
        <main id="main-content" className="wikihub-main">
          {children}
        </main>
      </div>
    </div>
  );
}
