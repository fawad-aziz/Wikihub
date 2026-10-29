"use client";

import { useState } from "react";
import type { PageNode } from "@wikihub/core";
import { pageHref } from "../lib/page";
import type { DeleteArgs, MoveArgs, MovePreview, PageActionResult } from "../lib/pageActions";
import { DeleteDialog } from "./DeleteDialog";
import { MoveDialog } from "./MoveDialog";

interface SubPage {
  title: string;
  path: string;
}

interface PageToolbarProps {
  title: string;
  /** Encoded page path. */
  path: string;
  tree: PageNode[];
  /** Sub-pages shown by the delete dialog (FR-07). */
  children: SubPage[];
  onPreviewMove: (args: MoveArgs) => Promise<MovePreview>;
  onMove: (args: MoveArgs) => Promise<PageActionResult>;
  onDelete: (args: DeleteArgs) => Promise<PageActionResult>;
}

/**
 * Per-page actions: edit, create a child, rename/move and delete. The
 * server actions enforce the contributor role (FR-10).
 */
export function PageToolbar({
  title,
  path,
  tree,
  children,
  onPreviewMove,
  onMove,
  onDelete,
}: PageToolbarProps) {
  const [dialog, setDialog] = useState<"move" | "delete" | null>(null);
  return (
    <div className="wikihub-page-actions">
      <a href={`${pageHref(path)}/edit`}>Edit</a>
      <a href={`${pageHref(path)}/new`}>New page under {title}</a>
      <button type="button" className="wikihub-button" onClick={() => setDialog("move")}>
        Move
      </button>
      <button type="button" className="wikihub-button" onClick={() => setDialog("delete")}>
        Delete
      </button>
      {dialog === "move" && (
        <div className="wikihub-dialog-slot">
          <MoveDialog
            pageTitle={title}
            path={path}
            tree={tree}
            onPreview={onPreviewMove}
            onMove={onMove}
            onMoved={(next) => window.location.assign(pageHref(next))}
            onClose={() => setDialog(null)}
          />
        </div>
      )}
      {dialog === "delete" && (
        <div className="wikihub-dialog-slot">
          <DeleteDialog
            title={title}
            path={path}
            children={children}
            onDelete={onDelete}
            onDeleted={(parent) => window.location.assign(parent === "" ? "/" : pageHref(parent))}
            onClose={() => setDialog(null)}
          />
        </div>
      )}
    </div>
  );
}
