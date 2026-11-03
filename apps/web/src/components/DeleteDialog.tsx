"use client";

import { useEffect, useRef, useState } from "react";
import { pageHref } from "../lib/page";
import type { DeleteArgs, PageActionResult } from "../lib/pageActions";

interface SubPage {
  title: string;
  path: string;
}

interface DeleteDialogProps {
  title: string;
  /** Encoded page path, used as the delete ref. */
  path: string;
  /** Sub-pages removed together with the page (FR-07). */
  children: SubPage[];
  onDelete: (args: DeleteArgs) => Promise<PageActionResult>;
  /** Called with the parent directory ("" for the wiki root). */
  onDeleted?: (parent: string) => void;
  onClose?: () => void;
}

function parentOf(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? "" : path.slice(0, i);
}

/**
 * Delete confirmation dialog: names every sub-page that will be removed with
 * the page (FR-07).
 */
export function DeleteDialog({
  title,
  path,
  children,
  onDelete,
  onDeleted,
  onClose,
}: DeleteDialogProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const parent = parentOf(path);

  // Open as a native modal; fall back to the open attribute where showModal
  // is unavailable (older jsdom).
  useEffect(() => {
    const el = dialogRef.current;
    if (el === null || el.open) return;
    try {
      el.showModal();
    } catch {
      el.setAttribute("open", "open");
    }
    el.focus();
  }, []);

  useEffect(() => {
    if (onClose === undefined) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function handleDelete() {
    setBusy(true);
    setError(null);
    const result = await onDelete({ ref: path });
    setBusy(false);
    if (!result.ok) {
      setError(result.reason);
      return;
    }
    if (onDeleted !== undefined) onDeleted(parent);
    else window.location.assign(parent === "" ? "/" : pageHref(parent));
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-label="Delete page"
      onCancel={(event) => {
        event.preventDefault();
        if (onClose !== undefined) onClose();
      }}
    >
      <div className="dialog__head">
        <h2>Delete {title}?</h2>
      </div>
      <div className="dialog__body">
        {children.length > 0 ? (
          <>
            <p>
              It has {children.length} sub-page{children.length === 1 ? "" : "s"}, which will be
              deleted too:
            </p>
            <ul className="link-list">
              {children.map((child) => (
                <li key={child.path}>{child.title}</li>
              ))}
            </ul>
          </>
        ) : (
          <p>This page has no sub-pages.</p>
        )}
        {error !== null && (
          <p role="alert" className="field__error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog__foot">
        <button
          type="button"
          className="btn btn--danger-solid"
          onClick={handleDelete}
          disabled={busy}
        >
          Delete page
        </button>
        {onClose !== undefined && (
          <button type="button" className="btn" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </dialog>
  );
}
