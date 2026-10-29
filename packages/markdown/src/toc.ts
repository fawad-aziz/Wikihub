import { visit } from "unist-util-visit";
import type { Paragraph, Root } from "mdast";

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
 * Replaces a paragraph that is exactly `[[_TOC_]]` with a TOC placeholder.
 * Matching uses the raw source (via node positions) because remark parses
 * the `_TOC_` run as emphasis, which would drop the underscores from the
 * mdast text content.
 */
export function tocPlugin(): (tree: Root, file: SourceFile) => void {
  return (tree, file) => {
    visit(tree, "paragraph", (node: Paragraph, index, parent) => {
      if (typeof index !== "number" || !parent) return;
      if (sourceText(file, node) !== "[[_TOC_]]") return;
      parent.children[index] = {
        type: "html",
        value: '<div class="wikihub-toc" id="wikihub-toc"></div>',
      };
    });
  };
}
