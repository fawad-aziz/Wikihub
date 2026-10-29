/** Escapes a string for safe inclusion as HTML text. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fenceChar(line: string): string | null {
  const m = line.match(/^\s*(`{3,}|~{3,})/);
  return m ? (m[1] as string).charAt(0) : null;
}

const IMAGE_SIZE_RE = /(!\[[^\]]*\])\((\S+)\s+=([0-9]+x?[0-9]*)\)/g;
const INLINE_MATH_RE = /\$([^\s$](?:[^$\n]*[^\s$])?)\$/g;

function transformOutsideCode(line: string, fn: (segment: string) => string): string {
  const parts = line.split(/(`[^`]*`)/g);
  return parts.map((part, i) => (i % 2 === 1 ? part : fn(part))).join("");
}

function inlinePrepass(line: string): string {
  return transformOutsideCode(line, (segment) =>
    segment
      .replace(
        IMAGE_SIZE_RE,
        (_m, bang: string, url: string, size: string) => `${bang}(${url} "wikihub-size:${size}")`,
      )
      .replace(
        INLINE_MATH_RE,
        (_m, inner: string) =>
          `<span class="wikihub-math wikihub-math-inline">${escapeHtml(inner)}</span>`,
      ),
  );
}

interface BlockState {
  kind: "math" | "mermaid";
  buffer: string[];
}

/**
 * A pure-text prepass run before parsing (PRD M5/M6). It converts:
 *   - `$$block$$` (line-anchored, possibly multi-line) math to a
 *     `<div class="wikihub-math wikihub-math-block">` placeholder,
 *   - inline `$...$` math to a `<span class="wikihub-math wikihub-math-inline">`,
 *   - ADO `![alt](url =WxH)` image sizes to a `wikihub-size:` markdown title,
 *   - `::: mermaid ... :::` blocks to a `<div class="mermaid">` placeholder.
 * Fenced code blocks and inline code spans are left untouched.
 */
export function prepass(source: string): string {
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  let fence: string | null = null;
  let block: BlockState | null = null;
  for (const line of lines) {
    if (block !== null) {
      const closer = block.kind === "math" ? "$$" : ":::";
      if (line.trim() === closer) {
        const cls = block.kind === "math" ? "wikihub-math wikihub-math-block" : "mermaid";
        out.push(`<div class="${cls}">${escapeHtml(block.buffer.join("\n"))}</div>`);
        block = null;
      } else {
        block.buffer.push(line);
      }
      continue;
    }
    const fc = fenceChar(line);
    if (fc !== null) {
      if (fence === null) fence = fc;
      else if (fence === fc) fence = null;
      out.push(line);
      continue;
    }
    if (fence !== null) {
      out.push(line);
      continue;
    }
    const trimmed = line.trim();
    if (trimmed === "$$") {
      block = { kind: "math", buffer: [] };
      continue;
    }
    if (/^:::\s*mermaid\s*$/.test(trimmed)) {
      block = { kind: "mermaid", buffer: [] };
      continue;
    }
    out.push(inlinePrepass(line));
  }
  if (block !== null) {
    const cls = block.kind === "math" ? "wikihub-math wikihub-math-block" : "mermaid";
    out.push(`<div class="${cls}">${escapeHtml(block.buffer.join("\n"))}</div>`);
  }
  return out.join("\n");
}
