import { visit } from "unist-util-visit";
import type { Element, Root, Text } from "hast";

/** Produces a GitHub-style anchor slug from heading text. */
export function slugify(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .replace(/\s+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function textContent(node: Element): string {
  let out = "";
  for (const child of node.children) {
    if (child.type === "text") out += (child as Text).value;
    else if (child.type === "element") out += textContent(child as Element);
  }
  return out;
}

/** Adds unique, GitHub-style `id` attributes to heading elements. */
export function addHeadingIds(): (tree: Root) => void {
  return (tree: Root) => {
    const seen = new Map<string, number>();
    visit(tree, "element", (node: Element) => {
      if (!/^h[1-6]$/.test(node.tagName)) return;
      const base = slugify(textContent(node));
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      node.properties.id = count === 0 ? base : `${base}-${count + 1}`;
    });
  };
}
