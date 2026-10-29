"use client";

import { useMemo, useState } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import type { ActionResult, SaveArgs } from "../lib/actions";
import { pageHref } from "../lib/page";
import { uploadFileAsMarkdown } from "../lib/upload";
import { MarkdownEditor } from "./MarkdownEditor";
import { PageRenderer } from "./PageRenderer";

export type { SaveArgs };

interface EditorProps {
  /** Encoded page path, used as the update ref. */
  path: string;
  title: string;
  initialContent: string;
  /** Blob SHA the draft was based on. */
  sha: string;
  onSave: (args: SaveArgs) => Promise<ActionResult>;
  onSaved?: (path: string) => void;
}

interface ConflictState {
  currentSha: string;
  currentContent: string;
}

/** Renders the newer page body so its paragraphs are inspectable. */
function NewerVersion({ source }: { source: string }) {
  const html = useMemo(() => renderMarkdown(source).html, [source]);
  return (
    <div className="wikihub-conflict-newer">
      <PageRenderer key={source} html={html} />
    </div>
  );
}

/**
 * Page editor: markdown with a live preview and one Save button. A stale base
 * SHA surfaces the conflict screen, which keeps both versions (FR-05, FR-13).
 */
export function Editor({ path, title, initialContent, sha, onSave, onSaved }: EditorProps) {
  const [content, setContent] = useState(initialContent);
  const [ifSha, setIfSha] = useState(sha);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);

  async function handleSave(baseSha?: string) {
    setSaving(true);
    setError(null);
    const result = await onSave({ ref: path, content, ifSha: baseSha ?? ifSha });
    setSaving(false);
    if (result.ok) {
      setConflict(null);
      setIfSha(result.sha);
      if (onSaved !== undefined) onSaved(result.path);
      else window.location.assign(pageHref(result.path));
      return;
    }
    if (result.status === 409) {
      setConflict({ currentSha: result.currentSha, currentContent: result.currentContent });
      return;
    }
    setError(result.reason);
  }

  function useIncomingVersion() {
    if (conflict === null) return;
    setContent(conflict.currentContent);
    setIfSha(conflict.currentSha);
    setConflict(null);
  }

  return (
    <div className="wikihub-editor">
      <h1>Edit {title}</h1>
      <MarkdownEditor value={content} onChange={setContent} onUploadFile={uploadFileAsMarkdown} />
      {conflict !== null && (
        <section className="wikihub-conflict" aria-label="Save conflict">
          <h2>The page changed while you were editing</h2>
          <p>Your draft is preserved in the editor; the current page content is shown here.</p>
          <NewerVersion source={conflict.currentContent} />
          <div className="wikihub-actions">
            <button
              type="button"
              className="wikihub-button"
              onClick={() => handleSave(conflict.currentSha)}
              disabled={saving}
            >
              Overwrite with my version
            </button>
            <button
              type="button"
              className="wikihub-button"
              onClick={useIncomingVersion}
              disabled={saving}
            >
              Use newer version
            </button>
          </div>
        </section>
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
          onClick={() => handleSave()}
          disabled={saving}
        >
          Save
        </button>
        <a href={pageHref(path)}>Cancel</a>
      </div>
    </div>
  );
}
