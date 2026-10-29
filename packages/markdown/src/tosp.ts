import { visit } from "unist-util-visit";
import type { Paragraph, Root } from "mdast";
import { escapeHtml } from "./prepass.js";
import type { TospPage } from "./types.js";

/** Unified's file argument, structurally (avoids a vfile dependency). */
interface SourceFile {
  value: unknown;
}

/** Raw source text of a positioned node, including markdown punctuation. */
function sourceText(file: SourceFile, node: Paragraph): string {
  const pos = node.position;
  if (!pos) return "";
  return String(file.value).slice(pos.start.offset, pos.end.offset).trim();
}

/**
 * Replaces a paragraph that is exactly `[[_TOSP_]]` with a sub-pages list.
 * Matching uses the raw source (via node positions) because remark parses
 * the `_TOSP_` run as emphasis, which would drop the underscores from the
 * mdast text content.
 */
export function tospPlugin(
  resolve?: (basePath: string) => TospPage[],
): (tree: Root, file: SourceFile) => void {
  return (tree, file) => {
    visit(tree, "paragraph", (node: Paragraph, index, parent) => {
      if (typeof index !== "number" || !parent) return;
      if (sourceText(file, node) !== "[[_TOSP_]]") return;
      const pages = resolve ? resolve("") : [];
      const items = pages
        .map((p) => `<li><a href="/wiki/${p.path}">${escapeHtml(p.title)}</a></li>`)
        .join("");
      const html = pages.length === 0 ? "" : `<div class="wikihub-tosp"><ul>${items}</ul></div>`;
      parent.children[index] = { type: "html", value: html };
    });
  };
}
