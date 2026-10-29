import {
  classifyHref,
  findPage,
  joinPaths,
  resolveRefPath,
  titleToFileName,
  type PageNode,
} from "@wikihub/core";
import { renderMarkdown, type Heading, type TospPage } from "@wikihub/markdown";
import type { WikiStore } from "@wikihub/storage";
import { pageHref } from "./page";

export interface RenderedPage {
  html: string;
  headings: Heading[];
  frontmatter: Record<string, unknown> | null;
}

interface HastElement {
  type?: unknown;
  tagName?: unknown;
  properties?: Record<string, unknown>;
  children?: unknown[];
}

function visitHast(node: unknown, fn: (el: HastElement) => void): void {
  if (typeof node !== "object" || node === null) return;
  const el = node as HastElement;
  if (el.type === "element" && typeof el.tagName === "string") fn(el);
  for (const child of el.children ?? []) visitHast(child, fn);
}

function anchorOf(href: string): string {
  const i = href.indexOf("#");
  return i === -1 ? "" : href.slice(i);
}

function titleFallback(tree: PageNode[], target: string): PageNode | null {
  try {
    return findPage(tree, titleToFileName(target));
  } catch {
    return null;
  }
}

function resolveNode(tree: PageNode[], target: string): PageNode | null {
  return findPage(tree, target) ?? titleFallback(tree, target);
}

/**
 * Rewrites one link or image URL to a web URL. Returns null when the href
 * must be left untouched (external, anchor, or unresolvable).
 */
function rewriteHref(
  href: string,
  tree: PageNode[],
  redirects: Record<string, string>,
  currentDir: string,
): string | null {
  const kind = classifyHref(href);
  if (kind === "anchor" || kind === "external") return null;
  if (kind === "attachment") {
    const body = href.startsWith("/") ? href : `/${joinPaths(currentDir, href)}`;
    const match = body.match(/\.attachments\/([^?#]+)$/);
    const file = match === null ? undefined : match[1];
    if (file === undefined || file === "") return null;
    return `/attachments/${file}${anchorOf(href)}`;
  }
  if (kind === "pageId") {
    const id = href.match(/[?&]pageId=(\d+)/)?.[1];
    const mapped = id === undefined ? undefined : redirects[id];
    if (mapped === undefined) return null;
    const target = resolveRefPath(mapped);
    if (target === null) return null;
    const node = resolveNode(tree, target);
    return node === null ? null : pageHref(node.path) + anchorOf(href);
  }
  const body = kind === "relative" ? joinPaths(currentDir, href) : href;
  const target = resolveRefPath(body);
  if (target === null) return null;
  const node = resolveNode(tree, target);
  return node === null ? null : pageHref(node.path) + anchorOf(href);
}

/**
 * HAST plugin (the `plugins` option of renderMarkdown) that rewrites every
 * internal link and image URL to a web URL. Server-side only.
 */
export function rewriteWikiLinks(
  tree: PageNode[],
  redirects: Record<string, string>,
  currentDir: string,
): (root: unknown) => void {
  return (root) => {
    visitHast(root, (el) => {
      const isLink = el.tagName === "a";
      const isImage = el.tagName === "img";
      if (!isLink && !isImage) return;
      const raw = isLink ? el.properties?.href : el.properties?.src;
      if (typeof raw !== "string" || el.properties === undefined) return;
      const next = rewriteHref(raw, tree, redirects, currentDir);
      if (next === null) return;
      if (isLink) el.properties.href = next;
      else el.properties.src = next;
    });
  };
}

function dirOf(pagePath: string): string {
  const i = pagePath.lastIndexOf("/");
  return i === -1 ? "" : pagePath.slice(0, i);
}

/**
 * Reads a page from the store and renders its markdown to sanitized HTML with
 * the ADO extensions (TOC, TOSP, mermaid, math, image sizes) and web-ready
 * links (PRD FR-02).
 */
export async function renderPage(
  store: WikiStore,
  tree: PageNode[],
  redirects: Record<string, string>,
  node: PageNode,
): Promise<RenderedPage> {
  const { content } = await store.readFile(`${node.path}.md`);
  const tosp = (): TospPage[] => node.children.map((c) => ({ title: c.title, path: c.path }));
  const { html, headings, frontmatter } = renderMarkdown(content, {
    tosp,
    plugins: [rewriteWikiLinks(tree, redirects, dirOf(node.path))],
  });
  return { html, headings, frontmatter };
}
