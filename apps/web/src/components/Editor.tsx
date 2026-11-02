"use client";

import { useMemo, useState } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import { extractFrontMatter, parseFrontMatter, replaceFrontMatter } from "@wikihub/core";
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

/** The IA-01 metadata fields shown in the collapsible form (M24). */
const META_FIELDS = [
  { key: "component", label: "Component" },
  { key: "apis", label: "APIs" },
  { key: "depends_on", label: "Depends on" },
  { key: "version", label: "Version" },
  { key: "owner", label: "Owner" },
];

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

  const metaValues = useMemo(() => {
    const { raw } = extractFrontMatter(content);
    const fm = (raw !== null ? parseFrontMatter(raw) : null) ?? {};
    const out: Record<string, string> = {};
    for (const { key } of META_FIELDS) {
      const value = fm[key];
      out[key] = typeof value === "string" ? value : Array.isArray(value) ? value.join(", ") : "";
    }
    return out;
  }, [content]);

  /** Rewrites only the front matter block; the body stays byte-identical. */
  function setMetaField(key: string, value: string) {
    const { raw } = extractFrontMatter(content);
    const fm = (raw !== null ? parseFrontMatter(raw) : null) ?? {};
    if (value === "") delete fm[key];
    else fm[key] = value;
    setContent(replaceFrontMatter(content, Object.keys(fm).length === 0 ? null : fm));
  }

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
      <details className="wikihub-metadata" open>
        <summary>Page metadata</summary>
        <div className="wikihub-metadata-grid">
          {META_FIELDS.map(({ key, label }) => (
            <label className="wikihub-field" key={key}>
              <span>{label}</span>
              <input
                value={metaValues[key] ?? ""}
                onChange={(event) => setMetaField(key, event.target.value)}
              />
            </label>
          ))}
        </div>
      </details>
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
