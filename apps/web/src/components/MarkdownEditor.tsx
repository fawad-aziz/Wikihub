"use client";

import { useMemo, useRef, useState } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import type { UploadOutcome } from "../lib/upload";
import { PageRenderer } from "./PageRenderer";

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Uploads a pasted or dropped file; its markdown is inserted at the caret. */
  onUploadFile?: (file: File) => Promise<UploadOutcome>;
}

/** Markdown source editor with a live, sanitised preview (FR-04, FR-05).
 *  Pasted or dropped files are uploaded to .attachments/ and inserted as
 *  Markdown (FR-09, M14). */
export function MarkdownEditor({ value, onChange, onUploadFile }: MarkdownEditorProps) {
  const html = useMemo(() => renderMarkdown(value).html, [value]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  async function handleFile(file: File) {
    if (onUploadFile === undefined) return;
    setUploadError(null);
    setUploading(true);
    try {
      const outcome = await onUploadFile(file);
      if ("markdown" in outcome) {
        const caret = textareaRef.current?.selectionStart ?? 0;
        const current = valueRef.current;
        onChange(current.slice(0, caret) + outcome.markdown + current.slice(caret));
      } else {
        setUploadError(outcome.error);
      }
    } finally {
      setUploading(false);
    }
  }

  function filesFromClipboard(event: React.ClipboardEvent<HTMLTextAreaElement>): File[] {
    const data = event.clipboardData;
    if (data === null || data === undefined) return [];
    const fromItems: File[] = [];
    if (data.items !== null && data.items !== undefined) {
      for (const item of Array.from(data.items)) {
        if (item.kind !== "file") continue;
        const file = item.getAsFile();
        if (file !== null) fromItems.push(file);
      }
    }
    return fromItems.length > 0 ? fromItems : Array.from(data.files);
  }

  function onPaste(event: React.ClipboardEvent<HTMLTextAreaElement>) {
    if (onUploadFile === undefined) return;
    const files = filesFromClipboard(event);
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) void handleFile(file);
  }

  function onDrop(event: React.DragEvent<HTMLDivElement>) {
    if (onUploadFile === undefined) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    event.preventDefault();
    for (const file of files) void handleFile(file);
  }

  function onDragOver(event: React.DragEvent<HTMLDivElement>) {
    if (onUploadFile === undefined) return;
    event.preventDefault();
  }

  return (
    <div className="wikihub-editor-grid" onDrop={onDrop} onDragOver={onDragOver}>
      <label className="wikihub-field">
        <span>Markdown</span>
        <textarea
          ref={textareaRef}
          aria-label="Markdown source"
          className="wikihub-editor-source"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
        />
      </label>
      <div className="wikihub-editor-preview">
        <PageRenderer key={value} html={html} />
      </div>
      {uploading && <p className="wikihub-upload-status">Uploading attachment…</p>}
      {uploadError !== null && (
        <p role="alert" className="wikihub-error">
          {uploadError}
        </p>
      )}
    </div>
  );
}
