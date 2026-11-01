"use client";

import { useMemo, useRef, useState } from "react";
import { renderMarkdown } from "@wikihub/markdown";
import type { UploadOutcome } from "../lib/upload";
import { PageRenderer } from "./PageRenderer";

type ToolKind = "wrap" | "link" | "line" | "block";

interface ToolbarTool {
  /** Accessible name and tooltip. */
  label: string;
  kind: ToolKind;
  /** wrap: markers placed around the selection. */
  marker?: string;
  /** wrap: text inserted (and selected) when nothing is selected. */
  placeholder?: string;
  /** line: prefix added to each selected line, by index. */
  prefix?: (index: number) => string;
  /** block: full template inserted at the caret. */
  template?: string;
}

const TABLE_TEMPLATE = "| Column A | Column B |\n| --- | --- |\n|  |  |\n";
const MERMAID_TEMPLATE = "```mermaid\ngraph TD\n  A --> B\n```\n";
const MATH_TEMPLATE = "$$\nE = mc^2\n$$\n";

const TOOLS: ToolbarTool[] = [
  { label: "Bold", kind: "wrap", marker: "**", placeholder: "bold" },
  { label: "Italic", kind: "wrap", marker: "*", placeholder: "italic" },
  { label: "Inline code", kind: "wrap", marker: "`", placeholder: "code" },
  { label: "Heading 2", kind: "line", prefix: () => "## " },
  { label: "Bulleted list", kind: "line", prefix: () => "- " },
  { label: "Numbered list", kind: "line", prefix: (index) => `${index + 1}. ` },
  { label: "Quote", kind: "line", prefix: () => "> " },
  { label: "Link", kind: "link" },
  { label: "Table", kind: "block", template: TABLE_TEMPLATE },
  { label: "Mermaid diagram", kind: "block", template: MERMAID_TEMPLATE },
  { label: "Math", kind: "block", template: MATH_TEMPLATE },
];

/** Computes the next value and selection range for a toolbar action. */
function applyTool(
  tool: ToolbarTool,
  value: string,
  start: number,
  end: number,
): { next: string; sel: [number, number] } {
  const selected = value.slice(start, end);
  if (tool.kind === "wrap") {
    const marker = tool.marker ?? "";
    const inner = selected !== "" ? selected : (tool.placeholder ?? "");
    const next = value.slice(0, start) + marker + inner + marker + value.slice(end);
    const from = start + marker.length;
    return { next, sel: [from, from + inner.length] };
  }
  if (tool.kind === "link") {
    if (selected !== "") {
      const next = value.slice(0, start) + `[${selected}](https://)` + value.slice(end);
      const urlAt = start + selected.length + 3;
      return { next, sel: [urlAt, urlAt + 8] };
    }
    const next = value.slice(0, start) + "[link text](https://)" + value.slice(end);
    return { next, sel: [start + 1, start + 10] };
  }
  if (tool.kind === "line") {
    const prefix = tool.prefix ?? (() => "");
    if (start === end) {
      const next = value.slice(0, start) + prefix(0) + value.slice(end);
      const from = start + prefix(0).length;
      return { next, sel: [from, from] };
    }
    const lineStart = value.lastIndexOf("\n", start - 1) + 1;
    const block = value.slice(lineStart, end);
    const prefixed = block
      .split("\n")
      .map((line, index) => prefix(index) + line)
      .join("\n");
    const next = value.slice(0, lineStart) + prefixed + value.slice(end);
    const from = lineStart + prefix(0).length;
    return { next, sel: [from, from + block.length] };
  }
  const template = tool.template ?? "";
  const before = start > 0 && value.charAt(start - 1) !== "\n" ? "\n" : "";
  const after = end < value.length && value.charAt(end) !== "\n" ? "\n" : "";
  const next = value.slice(0, start) + before + template + after + value.slice(end);
  const from = start + before.length;
  return { next, sel: [from, from + template.length] };
}

interface MarkdownEditorProps {
  value: string;
  onChange: (value: string) => void;
  /** Uploads a pasted or dropped file; its markdown is inserted at the caret. */
  onUploadFile?: (file: File) => Promise<UploadOutcome>;
  /** Optional control rendered next to the field label (e.g. "Insert heading"). */
  trailingLabel?: React.ReactNode;
}

/** Markdown source editor with a formatting toolbar, a live sanitised
 *  preview, and paste/drop attachment upload (FR-04, FR-05, FR-09, M14). */
export function MarkdownEditor({
  value,
  onChange,
  onUploadFile,
  trailingLabel,
}: MarkdownEditorProps) {
  const html = useMemo(() => renderMarkdown(value).html, [value]);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const valueRef = useRef(value);
  valueRef.current = value;
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  function applyToolbarTool(tool: ToolbarTool) {
    const el = textareaRef.current;
    if (el === null) return;
    const { next, sel } = applyTool(
      tool,
      valueRef.current,
      el.selectionStart ?? 0,
      el.selectionEnd ?? 0,
    );
    onChange(next);
    requestAnimationFrame(() => {
      const node = textareaRef.current;
      if (node === null) return;
      node.focus();
      node.setSelectionRange(sel[0], sel[1]);
    });
  }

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
      <div className="wikihub-field wikihub-field-md">
        <div className="wikihub-field-head">
          <span>Markdown</span>
          {trailingLabel}
        </div>
        <div className="wikihub-toolbar">
          {TOOLS.map((tool) => (
            <button
              key={tool.label}
              type="button"
              data-tool={tool.label}
              onClick={() => applyToolbarTool(tool)}
            >
              {tool.label}
            </button>
          ))}
        </div>
        <textarea
          ref={textareaRef}
          aria-label="Markdown source"
          className="wikihub-editor-source"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          onPaste={onPaste}
        />
      </div>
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
