// M30: impact comment on pull requests (IA-07). When a PR touches wiki
// pages, the shared candidate + judge pipeline runs on the changed pages and
// one marked comment is created or updated on the PR. Report only: the
// comment never edits pages.
import { fileNameToTitle } from "@wikihub/core";
import {
  diffSummary,
  findCandidates,
  judgeChange,
  type Candidate,
  type ImpactIndex,
} from "@wikihub/impact";
import type { GitClient, GitHubStore } from "@wikihub/storage";
import {
  impactMode,
  makeImpactProviders,
  readWikiMeta,
  recordReport,
  type ImpactItem,
} from "@wikihub/cli";
import { getImpactIndex, impactDataDir } from "./impact";
import { pageHref } from "./page";

/** One wiki = one store, so the index repo key can be a constant. */
const REPO = "wiki";

/** Hidden marker that identifies our comment on a pull request. */
export function commentMarker(prNumber: number): string {
  return `<!-- wikihub-impact:pr-${prNumber} -->`;
}

/** The pull request facts the webhook passes to the pipeline. */
export interface PrEvent {
  number: number;
  draft: boolean;
  baseSha: string;
  headSha: string;
}

export interface PrImpactOptions {
  store: GitHubStore;
  pr: PrEvent;
  env?: NodeJS.ProcessEnv;
  /** Injected for tests: a prebuilt index. */
  index?: ImpactIndex;
}

export type PrImpactResult =
  | { status: "commented"; created: boolean; items: number }
  | { status: "shadow"; items: number }
  | { status: "skipped"; reason: "off" | "draft" | "no_wiki_pages" | "no_comment" };

/** PR-specific settings from the `impactPr` key of wikihub.config.json. */
export function prConfig(config: Record<string, unknown> | null): {
  skipDrafts: boolean;
  commentWhenEmpty: "line" | "none";
} {
  const raw = (config?.["impactPr"] ?? {}) as Record<string, unknown>;
  return {
    skipDrafts: raw["skipDrafts"] === true,
    commentWhenEmpty: raw["commentWhenEmpty"] === "none" ? "none" : "line",
  };
}

/** True for wiki page files (markdown, not hidden, not attachments). */
export function isWikiPageFile(filePath: string): boolean {
  return (
    filePath.endsWith(".md") && !filePath.startsWith(".") && !filePath.includes("/.attachments/")
  );
}

/** Merges per-page verdicts into deduplicated report items. */
function mergeItems(items: ImpactItem[], byPage: Map<string, ImpactItem>): void {
  for (const item of items) {
    const best = byPage.get(item.page);
    if (best === undefined || item.confidence > best.confidence) byPage.set(item.page, item);
  }
}

/** Runs the pipeline for every changed wiki page in the PR. */
async function collectItems(
  store: GitHubStore,
  pr: PrEvent,
  pages: string[],
  index: ImpactIndex,
  providers: ReturnType<typeof makeImpactProviders>,
): Promise<ImpactItem[]> {
  const byPage = new Map<string, ImpactItem>();
  for (const pagePath of pages) {
    const file = `${pagePath}.md`;
    const before = (await store.readFileAt(file, pr.baseSha)) ?? "";
    const after = (await store.readFileAt(file, pr.headSha)) ?? "";
    if (before === after) continue;
    if (diffSummary(before, after).trivial) continue;
    const change = { repo: REPO, path: file, before, after };
    const candidates = await findCandidates(change, {
      index,
      embedder: providers.embedder,
    });
    const judged = await judgeChange(change, candidates, { client: providers.llm, index });
    const signalsOf = new Map<string, Candidate>(candidates.map((c) => [c.page, c]));
    const items: ImpactItem[] = judged.verdicts
      .filter((verdict) => verdict.affected)
      .map((verdict) => ({
        page: verdict.page,
        signals: signalsOf.get(verdict.page)?.signals ?? [],
        reason: verdict.reason,
        quote: verdict.quote,
        confidence: verdict.confidence,
        score: signalsOf.get(verdict.page)?.score ?? 0,
      }));
    mergeItems(items, byPage);
  }
  return [...byPage.values()].sort(
    (a, b) => b.confidence - a.confidence || a.page.localeCompare(b.page),
  );
}

/** Display title: last path segment decoded back to its page title. */
export function titleOf(page: string): string {
  const base = page.replace(/\.md$/, "").split("/").pop() ?? page;
  try {
    return fileNameToTitle(base);
  } catch {
    return base;
  }
}

/** Renders the comment body (marker first, always present). */
export function renderComment(prNumber: number, items: ImpactItem[], empty: boolean): string {
  const marker = commentMarker(prNumber);
  if (empty) return `${marker}\n\n_No impact found for the changed wiki pages._\n`;
  const lines = [marker, "", "**Potentially affected pages** (Wikihub impact analysis)", ""];
  for (const item of items) {
    const signals = item.signals.length > 0 ? item.signals.join(", ") : "judge";
    lines.push(
      `- [${titleOf(item.page)}](${pageHref(item.page.replace(/\.md$/, ""))}) - ${Math.round(item.confidence * 100)}% (${signals})`,
    );
    lines.push(`  ${item.reason}`);
    if (item.quote !== "") lines.push(`  > ${item.quote}`);
  }
  lines.push("", "_Report only: no pages were changed._");
  return `${lines.join("\n")}\n`;
}

/** Creates the comment or updates our existing marked comment. */
export async function createOrUpdateComment(
  client: GitClient,
  store: GitHubStore,
  prNumber: number,
  body: string,
): Promise<boolean> {
  const marker = commentMarker(prNumber);
  const existing = await client.issues.listComments({
    owner: store.owner,
    repo: store.repo,
    issue_number: prNumber,
  });
  const found = existing.data.find((comment) => comment.body.includes(marker));
  if (found !== undefined) {
    await client.issues.updateComment({
      owner: store.owner,
      repo: store.repo,
      issue_number: prNumber,
      comment_id: found.id,
      body,
    });
    return false;
  }
  await client.issues.createComment({
    owner: store.owner,
    repo: store.repo,
    issue_number: prNumber,
    body,
  });
  return true;
}

/**
 * Runs the M30 pipeline for one pull request. Mode "off" skips everything;
 * "shadow" records the report on disk and posts no comment; "on" posts the
 * marked comment (created once, updated on later runs).
 */
export async function runPrImpact(options: PrImpactOptions): Promise<PrImpactResult> {
  const env = options.env ?? process.env;
  const { store, pr } = options;
  const meta = await readWikiMeta(store);
  const mode = impactMode(meta.config, env.NODE_ENV === "production");
  if (mode === "off") return { status: "skipped", reason: "off" };
  const settings = prConfig(meta.config);
  if (pr.draft && settings.skipDrafts) return { status: "skipped", reason: "draft" };
  const client = await store.client();
  const files = await client.pulls.listFiles({
    owner: store.owner,
    repo: store.repo,
    number: pr.number,
  });
  const pages = files.data
    .map((file) => file.filename)
    .filter(isWikiPageFile)
    .map((file) => file.slice(0, -".md".length));
  if (pages.length === 0) return { status: "skipped", reason: "no_wiki_pages" };
  const index = options.index ?? (await getImpactIndex(store));
  const providers = makeImpactProviders(env);
  const items = await collectItems(store, pr, pages, index, providers);
  if (mode === "shadow") {
    recordReport(impactDataDir(env), {
      mode: "shadow",
      path: `pr-${pr.number}`,
      trivial: false,
      items,
      errors: [],
      modelCalls: items.length,
      changedSections: [],
      addedSections: [],
      removedSections: [],
    });
    return { status: "shadow", items: items.length };
  }
  if (items.length === 0 && settings.commentWhenEmpty === "none") {
    return { status: "skipped", reason: "no_comment" };
  }
  const body = renderComment(pr.number, items, items.length === 0);
  const created = await createOrUpdateComment(client, store, pr.number, body);
  return { status: "commented", created, items: items.length };
}
