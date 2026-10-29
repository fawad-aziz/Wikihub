import { visit } from "unist-util-visit";
import type { Element, Root } from "hast";

const SIZE_TITLE = /^wikihub-size:([0-9]+)x?([0-9]*)$/;

/** Applies `wikihub-size:` image titles as width/height attributes (PRD M6). */
export function imageSizePlugin(): (tree: Root) => void {
  return (tree: Root) => {
    visit(tree, "element", (node: Element) => {
      if (node.tagName !== "img") return;
      const title = node.properties.title;
      if (typeof title !== "string") return;
      const m = SIZE_TITLE.exec(title.trim());
      if (!m) return;
      node.properties.width = Number(m[1]);
      if (m[2] !== undefined && m[2] !== "") node.properties.height = Number(m[2]);
      delete node.properties.title;
    });
  };
}
