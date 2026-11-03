"use client";

import { useEffect, useRef, useState } from "react";
import type { PageNode } from "@wikihub/core";
import { pageHref } from "../lib/page";
import type { MoveArgs, MovePreview, PageActionResult } from "../lib/pageActions";

interface MoveDialogProps {
  pageTitle: string;
  /** Encoded page path, used as the move ref. */
  path: string;
  tree: PageNode[];
  onPreview: (args: MoveArgs) => Promise<MovePreview>;
  onMove: (args: MoveArgs) => Promise<PageActionResult>;
  onMoved?: (path: string) => void;
  onClose?: () => void;
}

interface DestinationOption {
  node: PageNode;
  depth: number;
}

function flatten(nodes: PageNode[], depth: number): DestinationOption[] {
  const out: DestinationOption[] = [];
  for (const node of nodes) {
    out.push({ node, depth });
    out.push(...flatten(node.children, depth + 1));
  }
  return out;
}

/**
 * Rename/move dialog: shows how many inbound links will be rewritten before
 * the user confirms (FR-06).
 */
export function MoveDialog({
  pageTitle,
  path,
  tree,
  onPreview,
  onMove,
  onMoved,
  onClose,
}: MoveDialogProps) {
  const [title, setTitle] = useState(pageTitle);
  const [to, setTo] = useState("");
  const [preview, setPreview] = useState<MovePreview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const options = flatten(tree, 1);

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

  useEffect(() => {
    let stale = false;
    void (async () => {
      const next = await onPreview({ ref: path, to, title: title.trim() });
      if (!stale) setPreview(next);
    })();
    return () => {
      stale = true;
    };
  }, [to, title, path, onPreview]);

  async function handleMove() {
    setBusy(true);
    setError(null);
    const result = await onMove({ ref: path, to, title: title.trim() });
    setBusy(false);
    if (result.ok) {
      if (onMoved !== undefined) onMoved(result.path);
      else window.location.assign(pageHref(result.path));
      return;
    }
    setError(result.reason);
  }

  return (
    <dialog
      ref={dialogRef}
      className="dialog"
      aria-label="Move page"
      onCancel={(event) => {
        event.preventDefault();
        if (onClose !== undefined) onClose();
      }}
    >
      <div className="dialog__head">
        <h2>Move {pageTitle}</h2>
      </div>
      <div className="dialog__body">
        <div className="field">
          <label className="field__label" htmlFor="move-title">
            New title
          </label>
          <input
            id="move-title"
            className="input"
            value={title}
            onChange={(event) => setTitle(event.target.value)}
          />
        </div>
        <div className="field">
          <label className="field__label" htmlFor="move-dest">
            Destination
          </label>
          <select
            id="move-dest"
            className="select"
            value={to}
            onChange={(event) => setTo(event.target.value)}
          >
            <option value="">Wiki root</option>
            {options.map(({ node, depth }) => (
              <option key={node.path} value={node.path} disabled={node.path === path}>
                {"\u00A0\u00A0".repeat(depth - 1)}
                {node.title}
              </option>
            ))}
          </select>
        </div>
        {preview !== null && preview.ok && (
          <p role="status" className="field__hint">
            {preview.rewritten === 1
              ? "1 page with inbound links will be updated."
              : `${preview.rewritten} pages with inbound links will be updated.`}
          </p>
        )}
        {preview !== null && !preview.ok && (
          <p role="alert" className="field__error">
            {preview.reason}
          </p>
        )}
        {error !== null && (
          <p role="alert" className="field__error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog__foot">
        <button type="button" className="btn btn--primary" onClick={handleMove} disabled={busy}>
          Move page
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
