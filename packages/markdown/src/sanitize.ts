import { defaultSchema } from "hast-util-sanitize";
import type { Schema } from "hast-util-sanitize";

/**
 * Allowlist sanitiser schema (PRD NF-02), shaped for hast-util-sanitize v5.
 *
 * Built on defaultSchema, which already blocks executable tags (script,
 * iframe, object, embed, svg, math, form, base, meta, link, style, template)
 * and every `on*` handler (attributes are allowlisted; `strip: ['script']`
 * drops script contents). On top of the defaults we:
 * - allow the ADO elements `figure`, `figcaption`, `mark` (details/summary
 *   are already in the defaults),
 * - allow our class names (`wikihub-*`, `mermaid`) plus syntax-highlighting
 *   classes (`hljs`, `hljs-*`, `language-*`) on every element,
 * - disable clobbering so heading anchors and the TOC keep their plain ids
 *   (assumption recorded in docs/progress.md),
 * - restrict URL protocols to href: http/https/mailto and src: http/https/data
 *   (inline images work; `javascript:` and `data:text/html` links do not).
 */
const classDefinition = ["className", "hljs", /^(hljs-|language-|wikihub-).+/, "mermaid"] as [
  string,
  ...Array<string | RegExp>,
];

export const wikihubSchema: Schema = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), "figure", "figcaption", "mark"],
  attributes: {
    ...defaultSchema.attributes,
    "*": [...(defaultSchema.attributes?.["*"] ?? []), classDefinition],
  },
  clobber: [],
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["http", "https", "data"],
  },
};
