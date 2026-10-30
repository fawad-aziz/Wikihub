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
  const options = flatten(tree, 1);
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
    <section
      ref={sectionRef}
      role="dialog"
      aria-modal="true"
      tabIndex={-1}
      className="wikihub-dialog"
      aria-label="Move page"
    >
      <h2>Move {pageTitle}</h2>
      <label className="wikihub-field">
        <span>New title</span>
        <input value={title} onChange={(event) => setTitle(event.target.value)} />
      </label>
      <label className="wikihub-field">
        <span>Destination</span>
        <select aria-label="Destination" value={to} onChange={(event) => setTo(event.target.value)}>
          <option value="">Wiki root</option>
          {options.map(({ node, depth }) => (
            <option key={node.path} value={node.path} disabled={node.path === path}>
              {"\u00A0\u00A0".repeat(depth - 1)}
              {node.title}
            </option>
          ))}
        </select>
      </label>
      {preview !== null && preview.ok && (
        <p role="status" className="wikihub-move-preview">
          {preview.rewritten === 1
            ? "1 page with inbound links will be updated."
            : `${preview.rewritten} pages with inbound links will be updated.`}
        </p>
      )}
      {preview !== null && !preview.ok && (
        <p role="alert" className="wikihub-error">
          {preview.reason}
        </p>
      )}
      {error !== null && (
        <p role="alert" className="wikihub-error">
          {error}
        </p>
      )}
      <div className="wikihub-actions">
        <button
          type="button"
          className="wikihub-button wikihub-button-primary"
          onClick={handleMove}
          disabled={busy}
        >
          Move page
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
