"use client";

import { useMemo } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import { PageRenderer } from "./PageRenderer";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
}

/** Markdown source editor with a live, sanitised preview (FR-04, FR-05). */
export function MarkdownEditor({ value, onChange }: MarkdownEditorProps) {
  const html = useMemo(() => renderMarkdown(value).html, [value]);
  return (
    <div className="wikihub-editor-grid">
      <label className="wikihub-field">
        <span>Markdown</span>
        <textarea
          aria-label="Markdown source"
          className="wikihub-editor-source"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <div className="wikihub-editor-preview">
        <PageRenderer key={value} html={html} />
      </div>
    </div>
  );
}
