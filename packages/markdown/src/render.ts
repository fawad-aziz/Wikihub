import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";
import { visit } from "unist-util-visit";
import * as yaml from "yaml";
import type { Heading as MdHeading, Root, Text } from "mdast";
import { addHeadingIds, slugify } from "./headings.js";
import { imageSizePlugin } from "./imageSize.js";
import { mermaidPlugin } from "./mermaid.js";
import { prepass } from "./prepass.js";
import { wikihubSchema } from "./sanitize.js";
import { tocPlugin } from "./toc.js";
import { tospPlugin } from "./tosp.js";
import type { Heading, RenderOptions, RenderResult } from "./types.js";

function mdastText(node: unknown): string {
  let out = "";
  visit(node as Root, "text", (text: Text) => {
    out += text.value;
  });
  return out;
}

function extractHeadings(tree: Root): Heading[] {
  const out: Heading[] = [];
  const seen = new Map<string, number>();
  visit(tree, "heading", (node: MdHeading) => {
    const text = mdastText(node);
    const base = slugify(text);
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    out.push({ id: count === 0 ? base : `${base}-${count + 1}`, text, depth: node.depth });
  });
  return out;
}

function extractFrontmatter(tree: Root): Record<string, unknown> | null {
  let raw: string | null = null;
  visit(tree, (node) => {
    const type = (node as { type: string }).type;
    if (type === "yaml" || type === "frontmatter") raw = (node as { value: string }).value;
  });
  if (raw === null) return null;
  try {
    const parsed = yaml.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Renders a wiki page's markdown to sanitized HTML plus extracted headings and
 * front matter (PRD M5/M6). Pure (no I/O). A `tosp` resolver may be supplied for
 * the `[[_TOSP_]]` token, and extra hast `plugins` (e.g. link rewriting) run after
 * the built-in pipeline but before stringification.
 */
export function renderMarkdown(source: string, options: RenderOptions = {}): RenderResult {
  const text = prepass(source);
  const ast = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ["yaml"])
    .parse(text) as Root;
  const headings = extractHeadings(ast);
  const frontmatter = extractFrontmatter(ast);
  const processor = unified()
    .use(remarkParse)
    .use(remarkGfm)
    .use(remarkFrontmatter, ["yaml"])
    .use(tocPlugin)
    .use(tospPlugin, options.tosp)
    .use(mermaidPlugin)
    .use(remarkRehype, { allowDangerousHtml: true })
    .use(rehypeRaw)
    .use(rehypeSanitize, wikihubSchema)
    .use(addHeadingIds)
    .use(rehypeHighlight)
    .use(imageSizePlugin);
  for (const plugin of options.plugins ?? []) {
    processor.use(() => plugin as never);
  }
  processor.use(rehypeStringify);
  const html = processor.processSync(text).toString();
  return { html, headings, frontmatter };
}
