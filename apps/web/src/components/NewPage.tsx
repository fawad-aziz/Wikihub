"use client";

import { useState } from "react";
import { validateTitle, type PageNode } from "@wikihub/core";
import type { ActionResult } from "../lib/actions";
import { pageHref } from "../lib/page";
import { uploadFileAsMarkdown } from "../lib/upload";
import { MarkdownEditor } from "./MarkdownEditor";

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

/** New-page form: title, parent picker, and a markdown editor (FR-04). */
export function NewPage({ tree, parentPath, parentTitle, onCreate, onCreated }: NewPageProps) {
  const [title, setTitle] = useState("");
  const [parent, setParent] = useState(parentPath);
  const [content, setContent] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const entries = flatten(tree, 1);

  async function handleCreate() {
    const trimmed = title.trim();
    const check = validateTitle(trimmed);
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

  return (
    <div className="wikihub-newpage">
      <h1>{parentTitle === "" ? "New page" : `New page under ${parentTitle}`}</h1>
      <label className="wikihub-field">
        <span>Title</span>
        <input
          value={title}
          onChange={(event) => setTitle(event.target.value)}
          placeholder="Page title"
        />
      </label>
      <label className="wikihub-field">
        <span>Parent page</span>
        <select
          aria-label="Parent page"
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
      </label>
      <MarkdownEditor value={content} onChange={setContent} onUploadFile={uploadFileAsMarkdown} />
      {error !== null && (
        <p role="alert" className="wikihub-error">
          {error}
        </p>
      )}
      <div className="wikihub-actions">
        <button
          type="button"
          className="wikihub-button wikihub-button-primary"
          onClick={handleCreate}
          disabled={creating}
        >
          Create page
        </button>
      </div>
    </div>
  );
}
