"use client";

import { useMemo, useState } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import { extractFrontMatter, parseFrontMatter, replaceFrontMatter } from "@wikihub/core";
import type { ActionResult, SaveArgs } from "../lib/actions";
import type { ImpactCheckResult, ImpactItemView } from "../lib/impact";
import { pageHref } from "../lib/page";
import { uploadFileAsMarkdown } from "../lib/upload";
import { Icon } from "./Icon";
import { MarkdownEditor } from "./MarkdownEditor";
import { PageRenderer } from "./PageRenderer";
import { ImpactPanel } from "./ImpactPanel";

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
  /** Optional (M29): runs the impact pipeline on the draft. */
  onCheckImpact?: (args: { ref: string; content: string }) => Promise<ImpactCheckResult>;
  /** Optional (M29): records a Useful / Not useful rating from the panel. */
  onRate?: (item: ImpactItemView, useful: boolean) => Promise<unknown>;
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
  return <PageRenderer key={source} html={html} />;
}

/**
 * Page editor: markdown with a live preview and one Save button. A stale base
 * SHA surfaces the conflict screen, which keeps both versions (FR-05, FR-13).
 */
export function Editor({
  path,
  title,
  initialContent,
  sha,
  onSave,
  onSaved,
  onCheckImpact,
  onRate,
}: EditorProps) {
  const [content, setContent] = useState(initialContent);
  const [ifSha, setIfSha] = useState(sha);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState<ConflictState | null>(null);
  const [impact, setImpact] = useState<Exclude<ImpactCheckResult, { ok: false }> | null>(null);
  const [checking, setChecking] = useState(false);
  const [impactError, setImpactError] = useState<string | null>(null);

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

  async function handleCheckImpact() {
    if (onCheckImpact === undefined) return;
    setChecking(true);
    setImpactError(null);
    const result = await onCheckImpact({ ref: path, content });
    setChecking(false);
    if (result.ok) setImpact(result);
    else setImpactError(result.reason);
  }

  function useIncomingVersion() {
    if (conflict === null) return;
    setContent(conflict.currentContent);
    setIfSha(conflict.currentSha);
    setConflict(null);
  }

  return (
    <div className="editor">
      <div className="editor__bar">
        <span className="editor__status">Editing {title}</span>
        <span className="grow" />
        {onCheckImpact !== undefined && (
          <button
            type="button"
            className="btn"
            onClick={handleCheckImpact}
            disabled={checking || saving}
          >
            <Icon name="spark" />
            {checking ? "Checking impact" : "Check impact"}
          </button>
        )}
      </div>
      <details className="front-matter" open>
        <summary>Page metadata</summary>
        <div className="front-matter__grid">
          {META_FIELDS.map(({ key, label }) => (
            <div className="field" key={key}>
              <label className="field__label" htmlFor={`meta-${key}`}>
                {label}
              </label>
              <input
                id={`meta-${key}`}
                className="input"
                value={metaValues[key] ?? ""}
                onChange={(event) => setMetaField(key, event.target.value)}
              />
            </div>
          ))}
        </div>
      </details>
      <MarkdownEditor value={content} onChange={setContent} onUploadFile={uploadFileAsMarkdown} />
      {conflict !== null && (
        <section className="banner banner--warning" aria-label="Save conflict">
          <Icon name="warn" />
          <div>
            <p>
              The page changed while you were editing. Your draft is preserved in the editor; the
              current page content is shown here.
            </p>
            <NewerVersion source={conflict.currentContent} />
            <div className="conflict-actions">
              <button
                type="button"
                className="btn"
                onClick={() => handleSave(conflict.currentSha)}
                disabled={saving}
              >
                Overwrite with my version
              </button>
              <button type="button" className="btn" onClick={useIncomingVersion} disabled={saving}>
                Use newer version
              </button>
            </div>
          </div>
        </section>
      )}
      {error !== null && (
        <p role="alert" className="field__error">
          {error}
        </p>
      )}
      {impactError !== null && (
        <p role="alert" className="field__error">
          {impactError}
        </p>
      )}
      {impact !== null && (
        <ImpactPanel result={impact} onRate={onRate ?? (async () => undefined)} />
      )}
      <div className="editor__foot">
        <span className="editor__status">{saving ? "Saving…" : "Unsaved changes"}</span>
        <span className="grow" />
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => handleSave()}
          disabled={saving}
        >
          Save
        </button>
        <a className="btn" href={pageHref(path)}>
          Cancel
        </a>
      </div>
    </div>
  );
}
