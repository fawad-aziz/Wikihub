"use client";

import { useMemo, useState } from "react";
import { MAX_TITLE_LENGTH, titleToFileName, validateTitle, type PageNode } from "@wikihub/core";
import type { ActionResult } from "../lib/actions";
import { pageHref } from "../lib/page";
import { uploadFileAsMarkdown } from "../lib/upload";
import { MarkdownEditor } from "./MarkdownEditor";
import apiChangeTemplate from "../../../../packages/core/templates/api-change.md?raw";
import bugTemplate from "../../../../packages/core/templates/bug.md?raw";
import featureTemplate from "../../../../packages/core/templates/feature.md?raw";
import supportabilityTemplate from "../../../../packages/core/templates/supportability.md?raw";
/** The four IA-01 page templates, offered but never forced (M24). */
const TEMPLATES = [
  { id: "feature", label: "Feature", content: featureTemplate },
  { id: "supportability", label: "Supportability", content: supportabilityTemplate },
  { id: "bug", label: "Bug report", content: bugTemplate },
  { id: "api-change", label: "API change", content: apiChangeTemplate },
];

interface NewPageArgs {
  parent: string;
  title: string;
  content: string;
}

interface NewPageProps {
  tree: PageNode[];
  /** Default parent; "" is the wiki root. */
  parentPath: string;
  parentTitle: string;
  onCreate: (args: NewPageArgs) => Promise<ActionResult>;
  onCreated?: (path: string) => void;
}

interface TreeEntry {
  node: PageNode;
  depth: number;
}

function flatten(nodes: PageNode[], depth: number): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const node of nodes) {
    entries.push({ node, depth });
    entries.push(...flatten(node.children, depth + 1));
  }
  return entries;
}

/** Friendly, specific message for each invalid_title reason (PRD section 4). */
const REASON_HINTS: Record<string, string> = {
  path_separator: "Titles can't contain path separators (/ or \\).",
  too_long: `Titles are limited to ${MAX_TITLE_LENGTH} characters.`,
  control_character: "Titles can't contain control characters.",
  leading_or_trailing_dot: "Titles can't start or end with a dot.",
  reserved_name: "That name is reserved for the wiki layout.",
};

/** Live hint while typing; "empty" only surfaces on submit. */
function hintFor(reason: string | undefined): string | null {
  if (reason === undefined || reason === "empty") return null;
  return REASON_HINTS[reason] ?? "This title can't be used.";
}

/** The encoded file path the page will be created with, or null. */
function titleFileName(title: string, parent: string, ok: boolean): string | null {
  if (!ok || title === "") return null;
  try {
    const name = titleToFileName(title);
    return (parent === "" ? name : `${parent}/${name}`) + ".md";
  } catch {
    return null;
  }
}

function parentTitleOf(entries: TreeEntry[], path: string): string {
  const entry = entries.find(({ node }) => node.path === path);
  return entry?.node.title ?? "the chosen parent";
}

/** Starts the page with its own `# title` heading (FR-04). */
function withHeading(content: string, title: string): string {
  if (/^#\s/.test(content)) return content;
  const line = `# ${title}`;
  return content === "" ? `${line}\n` : `${line}\n\n${content}`;
}

/**
 * New-page form (FR-04): live title validation with a character counter, a
 * preview of the file name the page will be created with, a markdown editor
 * with live preview, and Cancel back to the parent. The server action
 * enforces the contributor role (FR-10).
 */
export function NewPage({ tree, parentPath, parentTitle, onCreate, onCreated }: NewPageProps) {
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState(parentPath);
  const [content, setContent] = useState("");
  const [template, setTemplate] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entries = useMemo(() => flatten(tree, 1), [tree]);
  const trimmed = title.trim();
  const check = validateTitle(trimmed);
  const hint = check.ok ? null : hintFor(check.reason);
  const preview = titleFileName(trimmed, parent, check.ok);

  async function handleCreate() {
    if (!check.ok) {
      setError(`Invalid title: ${check.reason ?? "invalid"}`);
      return;
    }
    setCreating(true);
    setError(null);
    const result = await onCreate({ parent, title: trimmed, content });
    setCreating(false);
    if (result.ok) {
      if (onCreated !== undefined) onCreated(result.path);
      else window.location.assign(pageHref(result.path));
      return;
    }
    if (result.status === 409) {
      setError("The page changed since you loaded it");
      return;
    }
    setError(result.reason);
  }

  function selectTemplate(id: string) {
    setTemplate(id);
    const chosen = TEMPLATES.find((t) => t.id === id);
    if (chosen !== undefined) setContent(chosen.content);
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void handleCreate();
  }

  return (
    <form className="page page--single" onSubmit={handleSubmit}>
      <article>
        <h1 className="page-title">
          {parentTitle === "" ? "New page" : `New page under ${parentTitle}`}
        </h1>

        <div className="newpage-row">
          <div className="field">
            <label className="field__label" htmlFor="np-title">
              Title
            </label>
            <input
              id="np-title"
              className="input"
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder={parentTitle === "" ? "Page title" : `Page title under ${parentTitle}`}
              aria-invalid={trimmed !== "" && !check.ok ? true : undefined}
            />
          </div>
          {title !== "" && (
            <span className={check.ok ? "stamp" : "stamp stamp--warn"}>
              {title.length} / {MAX_TITLE_LENGTH}
            </span>
          )}
        </div>

        {hint !== null && (
          <p className="field__hint" role="status">
            {hint}
          </p>
        )}

        <div className="field">
          <label className="field__label" htmlFor="np-parent">
            Parent page
          </label>
          <select
            id="np-parent"
            className="select"
            value={parent}
            onChange={(event) => setParent(event.target.value)}
          >
            <option value="">Wiki root</option>
            {entries.map(({ node, depth }) => (
              <option key={node.path} value={node.path}>
                {"\u00A0\u00A0".repeat(depth - 1)}
                {node.title}
              </option>
            ))}
          </select>
        </div>

        <div className="field">
          <label className="field__label" htmlFor="np-template">
            Template
          </label>
          <select
            id="np-template"
            className="select"
            value={template}
            onChange={(event) => selectTemplate(event.target.value)}
          >
            <option value="">Blank</option>
            {TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>

        {preview !== null && (
          <p className="stamp">
            Will be created as <code>{preview}</code>
            {parent === "" ? " at the wiki root." : ` under ${parentTitleOf(entries, parent)}.`}
          </p>
        )}

        <MarkdownEditor
          value={content}
          onChange={setContent}
          onUploadFile={uploadFileAsMarkdown}
          topSlot={
            <button
              type="button"
              className="btn btn--quiet"
              onClick={() => setContent(withHeading(content, trimmed))}
              disabled={!check.ok}
            >
              Insert heading
            </button>
          }
        />

        {error !== null && (
          <p role="alert" className="field__error">
            {error}
          </p>
        )}
        <div className="page-actions">
          <a className="btn" href={parent === "" ? "/" : pageHref(parent)}>
            Cancel
          </a>
          <button type="submit" className="btn btn--primary" disabled={creating}>
            {creating ? "Creating…" : "Create page"}
          </button>
        </div>
      </article>
    </form>
  );
}
