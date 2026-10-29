import { visit } from "unist-util-visit";
import type { Code, Root } from "mdast";
import { escapeHtml } from "./prepass.js";

/** Converts ```mermaid code fences into a client-rendered mermaid placeholder. */
export function mermaidPlugin(): (tree: Root) => void {
  return (tree: Root) => {
    visit(tree, "code", (node: Code, index, parent) => {
      if (typeof index !== "number" || !parent) return;
      if (node.lang !== "mermaid") return;
      parent.children[index] = {
        type: "html",
        value: `<div class="mermaid">${escapeHtml(node.value)}</div>`,
      };
    });
  };
}
