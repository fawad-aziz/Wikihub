"use client";

import { useEffect, useRef, useState } from "react";
import type { PageNode } from "@wikihub/core";
import { pageHref } from "../lib/page";
import type { DeleteArgs, MoveArgs, MovePreview, PageActionResult } from "../lib/pageActions";
import { Icon } from "./Icon";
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
 * Per-page actions: edit, plus an overflow menu for create-child,
 * rename/move and delete. The server actions enforce the contributor role
 * (FR-10).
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (menuOpen === false) return;
    const onDown = (event: MouseEvent): void => {
      if (menuRef.current !== null && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        menuButton.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [menuOpen]);

  const closeMenuAnd = (next: "move" | "delete"): void => {
    setMenuOpen(false);
    setDialog(next);
  };

  const closeDialog = (): void => {
    setDialog(null);
    menuButton.current?.focus();
  };

  return (
    <div className="page-actions">
      <a className="btn btn--primary" href={`${pageHref(path)}/edit`}>
        <Icon name="edit" />
        Edit
      </a>
      <div className="menu" ref={menuRef}>
        <button
          ref={menuButton}
          type="button"
          className="btn btn--icon"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label="More page actions"
          onClick={() => setMenuOpen((open) => !open)}
        >
          <Icon name="more" />
        </button>
        <div className="menu__panel" role="menu" hidden={!menuOpen}>
          <a className="menu__item" role="menuitem" href={`${pageHref(path)}/new`}>
            <Icon name="plus" />
            New subpage
          </a>
          <button
            type="button"
            className="menu__item"
            role="menuitem"
            onClick={() => closeMenuAnd("move")}
          >
            <Icon name="move" />
            Move or rename
          </button>
          <div className="menu__sep" />
          <button
            type="button"
            className="menu__item menu__item--danger"
            role="menuitem"
            onClick={() => closeMenuAnd("delete")}
          >
            <Icon name="trash" />
            Delete page
          </button>
        </div>
      </div>
      {dialog === "move" && (
        <MoveDialog
          pageTitle={title}
          path={path}
          tree={tree}
          onPreview={onPreviewMove}
          onMove={onMove}
          onMoved={(next) => window.location.assign(pageHref(next))}
          onClose={closeDialog}
        />
      )}
      {dialog === "delete" && (
        <DeleteDialog
          title={title}
          path={path}
          children={children}
          onDelete={onDelete}
          onDeleted={(parent) => window.location.assign(parent === "" ? "/" : pageHref(parent))}
          onClose={closeDialog}
        />
      )}
    </div>
  );
}
