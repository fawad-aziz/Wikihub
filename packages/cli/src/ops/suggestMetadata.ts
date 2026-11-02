/**
 * M31: front matter backfill (IA-10). Proposes title, apis and depends_on
 * for existing freeform pages, deterministically, and writes the proposals
 * as ONE pull request for human review - never directly to the default
 * branch. The body of every page stays byte-identical.
 */
import {
  extractFrontMatter,
  extractLinks,
  fileNameToTitle,
  forbidden,
  notFound,
  parseFrontMatter,
  replaceFrontMatter,
  resolveWikiTarget,
} from "@wikihub/core";
import { extractEntities } from "@wikihub/impact";
import type { Author, WikiStore } from "@wikihub/storage";
import { baseOf, dirOf, readWikiMeta } from "./common.js";

/** Front matter fields in schema order (M24); the order of `fields` output. */
const FIELD_ORDER = ["title", "template", "component", "apis", "depends_on", "version", "owner"];

/** One deterministic front matter proposal for one page. */
export interface MetadataProposal {
  /** Canonical page path (without .md). */
  path: string;
  /** The proposed full front matter mapping (existing fields preserved). */
  proposed: Record<string, unknown>;
  /** Fields added or changed, in schema order. */
  fields: string[];
  /** New page source: front matter block + byte-identical body. */
  content: string;
}

/** First ATX h1 of the body, or null. */
function firstH1(body: string): string | null {
  for (const line of body.split(/\r?\n/)) {
    const m = line.match(/^#[ \t]+(.+?)[ \t]*$/);
    if (m !== null) return m[1] ?? null;
  }
  return null;
}

/**
 * Derives front matter for one page: title from the first H1 (only when it
 * differs from the page title), apis from endpoint entities, depends_on
 * from wiki links that resolve to existing pages. Null when nothing would
 * change.
 */
export function suggestFrontMatter(
  pagePath: string,
  source: string,
  knownPages: ReadonlySet<string>,
): MetadataProposal | null {
  const { raw, body } = extractFrontMatter(source);
  const current = parseFrontMatter(raw ?? "") ?? {};
  const proposed: Record<string, unknown> = { ...current };
  const pageTitle = fileNameToTitle(baseOf(pagePath));
  const h1 = firstH1(body);
  if (h1 !== null && h1 !== pageTitle && current["title"] === undefined) proposed["title"] = h1;
  const apis = [
    ...new Set(
      extractEntities(source, pagePath)
        .filter((entity) => entity.type === "endpoint")
        .map((entity) => entity.value),
    ),
  ].sort();
  if (apis.length > 0 && current["apis"] === undefined) proposed["apis"] = apis;
  const deps = new Set<string>();
  for (const link of extractLinks(body)) {
    if (link.isImage) continue;
    const target = resolveWikiTarget(link.href, dirOf(pagePath));
    if (target !== null && target !== pagePath && knownPages.has(target)) deps.add(target);
  }
  const dependsOn = [...deps].sort();
  if (dependsOn.length > 0 && current["depends_on"] === undefined)
    proposed["depends_on"] = dependsOn;
  const fields = FIELD_ORDER.filter(
    (field) =>
      field in proposed && JSON.stringify(proposed[field]) !== JSON.stringify(current[field]),
  );
  if (fields.length === 0) return null;
  return {
    path: pagePath,
    proposed,
    fields,
    content: replaceFrontMatter(source, proposed),
  };
}

export interface SuggestOptions {
  author: Author;
  message?: string;
  /** Restrict the sweep to one page reference (default: every page). */
  path?: string;
}

export interface SuggestResult {
  proposals: MetadataProposal[];
  /** The single PR carrying all front matter changes, or null. */
  pr: { number: number; url: string; branch: string } | null;
  commit: string | null;
}

/**
 * Suggests front matter for the wiki's freeform pages and opens ONE pull
 * request with all the changes. Throws forbidden on stores without PR
 * support: the proposals must never land directly on the default branch.
 */
export async function opSuggestMetadata(
  store: WikiStore,
  options: SuggestOptions,
): Promise<SuggestResult> {
  if (!store.capabilities.pr) {
    throw forbidden(
      "suggest-metadata writes a pull request; this store cannot open pull requests",
      { reason: "no_pr_support" },
    );
  }
  const meta = await readWikiMeta(store);
  const known = new Set(Object.keys(meta.pages));
  const paths = options.path !== undefined ? [options.path] : [...Object.keys(meta.pages)].sort();
  const proposals: MetadataProposal[] = [];
  for (const pagePath of paths) {
    const source = meta.pages[pagePath];
    if (source === undefined) throw notFound(pagePath);
    const proposal = suggestFrontMatter(pagePath, source, known);
    if (proposal !== null) proposals.push(proposal);
  }
  if (proposals.length === 0) return { proposals: [], pr: null, commit: null };
  const baseSha = await store.head();
  const writes: Record<string, string> = {};
  for (const proposal of proposals) writes[`${proposal.path}.md`] = proposal.content;
  const message =
    options.message ??
    `Suggest front matter for ${proposals.length} page(s) [wikihub impact suggest-metadata]`;
  const result = await store.writeFiles({
    baseSha,
    writes,
    deletes: [],
    message,
    author: options.author,
    pr: true,
  });
  return { proposals, pr: result.pr, commit: result.sha };
}
