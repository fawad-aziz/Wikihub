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
  const parent = parentOf(path);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    sectionRef.current?.focus();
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
    <section
      ref={sectionRef}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      className="wikihub-dialog"
      aria-label="Delete page"
    >
      <h2>Delete {title}?</h2>
      {children.length > 0 ? (
        <>
          <p>
            It has {children.length} sub-page{children.length === 1 ? "" : "s"}, which will be
            deleted too:
          </p>
          <ul className="wikihub-delete-children">
            {children.map((child) => (
              <li key={child.path}>{child.title}</li>
            ))}
          </ul>
        </>
      ) : (
        <p>This page has no sub-pages.</p>
      )}
      {error !== null && (
        <p role="alert" className="wikihub-error">
          {error}
        </p>
      )}
      <div className="wikihub-actions">
        <button
          type="button"
          className="wikihub-button wikihub-button-danger"
          onClick={handleDelete}
          disabled={busy}
        >
          Delete page
        </button>
        {onClose !== undefined && (
          <button type="button" className="wikihub-button" onClick={onClose}>
            Cancel
          </button>
        )}
      </div>
    </section>
  );
}
