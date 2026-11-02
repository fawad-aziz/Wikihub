// M32: wiki impact for pull requests in the code repo (IA-11). A PR that
// changes a configured OpenAPI spec is parsed and diffed; the changed
// entities are matched against the wiki entity index and one marked
// comment is created or updated on the CODE PR. Report only: no wiki page
// is ever changed by this pipeline.
import {
  diffOpenApi,
  matchSpecEntities,
  parseOpenApi,
  type ImpactIndex,
  type SpecImpactItem,
} from "@wikihub/impact";
import { type GitClient, GitHubStore, type WikiStore } from "@wikihub/storage";
import { impactMode, readWikiMeta, recordReport, type ImpactMode } from "@wikihub/cli";
import { getImpactIndex, impactDataDir } from "./impact";
import { createOrUpdateComment, titleOf, type PrEvent } from "./prImpact";
import { pageHref } from "./page";

/** One wiki = one store, so the index repo key can be a constant. */
const REPO = "wiki";

/** One configured code repo from the `codeRepos` key of wikihub.config.json. */
export interface CodeRepoConfig {
  /** GitHub full name, e.g. "acme/orders-service". */
  repo: string;
  /** Spec files (repo-relative) to watch for changes. */
  specPaths: string[];
}

/** One spec file that failed to parse; reported, never ignored. */
export interface SpecError {
  file: string;
  error: string;
}

export interface CodeImpactOptions {
  /** Store of the code repo carrying the pull request. */
  codeStore: GitHubStore;
  /** Store of the wiki the spec is linked to. */
  wikiStore: WikiStore;
  pr: PrEvent;
  codeRepo: CodeRepoConfig;
  env?: NodeJS.ProcessEnv;
  /** Injected for tests: a prebuilt wiki index. */
  index?: ImpactIndex;
}

export type CodeImpactResult =
  | { status: "commented"; created: boolean; items: number; specErrors: SpecError[] }
  | { status: "shadow"; items: number; specErrors: SpecError[] }
  | { status: "skipped"; reason: "off" | "no_spec_changes" };

/** The configured code repo matching one GitHub full_name, or null. */
export function codeRepoFor(
  config: Record<string, unknown> | null,
  fullName: string,
): CodeRepoConfig | null {
  const raw = config?.["codeRepos"];
  if (!Array.isArray(raw)) return null;
  for (const entry of raw) {
    if (typeof entry !== "object" || entry === null) continue;
    const record = entry as Record<string, unknown>;
    if (record["repo"] !== fullName) continue;
    const specPaths = record["specPaths"];
    if (Array.isArray(specPaths) && specPaths.every((value) => typeof value === "string")) {
      return { repo: fullName, specPaths: specPaths as string[] };
    }
  }
  return null;
}

/** A GitHubStore for one configured code repo (token from the deployment env). */
export function makeCodeStore(
  codeRepo: CodeRepoConfig,
  env: NodeJS.ProcessEnv = process.env,
): GitHubStore {
  const [owner, repo] = codeRepo.repo.split("/");
  if (owner === undefined || repo === undefined || owner === "" || repo === "") {
    throw new Error(`code repo "${codeRepo.repo}" must be an "owner/repo" full name`);
  }
  return new GitHubStore({ owner, repo, env });
}

interface SpecState {
  file: string;
  before: string;
  after: string;
  parsed: ReturnType<typeof parseOpenApi>;
}

/** Reads the configured spec files at base/head; unchanged files are skipped. */
async function readSpecs(
  codeStore: GitHubStore,
  pr: PrEvent,
  specPaths: string[],
): Promise<SpecState[]> {
  const specs: SpecState[] = [];
  for (const file of specPaths) {
    const before = (await codeStore.readFileAt(file, pr.baseSha)) ?? "";
    const after = (await codeStore.readFileAt(file, pr.headSha)) ?? "";
    if (before === after) continue;
    specs.push({ file, before, after, parsed: parseOpenApi(after, file) });
  }
  return specs;
}

/** Merges per-page items across spec files. */
function mergeItems(items: SpecImpactItem[]): SpecImpactItem[] {
  const byPage = new Map<string, SpecImpactItem>();
  for (const item of items) {
    const best = byPage.get(item.page);
    if (best === undefined) {
      byPage.set(item.page, item);
      continue;
    }
    best.reason = `${best.reason}; ${item.reason}`;
    best.apis = [...new Set([...best.apis, ...item.apis])].sort();
  }
  return [...byPage.values()].sort((a, b) => a.page.localeCompare(b.page));
}

/** Renders the comment body (marker first, always present). */
export function renderCodeComment(
  prNumber: number,
  codeRepo: CodeRepoConfig,
  items: SpecImpactItem[],
  specErrors: SpecError[],
): string {
  const lines = [
    `<!-- wikihub-code-impact:pr-${prNumber} -->`,
    "",
    `**Wiki impact** for the OpenAPI change in \`${codeRepo.repo}\` #${prNumber}`,
    "",
  ];
  if (items.length === 0) {
    lines.push("_No wiki pages mention the changed spec entities._", "");
  } else {
    lines.push("**Potentially affected wiki pages**", "");
    for (const item of items) {
      lines.push(
        `- [${titleOf(item.page)}](${pageHref(item.page)}) - ${Math.round(item.confidence * 100)}% (code)`,
      );
      lines.push(`  ${item.reason}`);
      if (item.apis.length > 0)
        lines.push(`  Suggested front matter: apis: [${item.apis.join(", ")}]`);
    }
    lines.push("");
  }
  if (specErrors.length > 0) {
    lines.push("**Spec parse errors** (reported, not ignored)", "");
    for (const specError of specErrors) lines.push(`- ${specError.file}: ${specError.error}`);
    lines.push("");
  }
  lines.push("_Report only: no wiki pages were changed._");
  return `${lines.join("\n")}\n`;
}

/**
 * Runs the M32 pipeline for one code-repo pull request: reads the changed
 * specs, diffs them, matches the changed entities against the wiki index
 * and posts one marked comment on the code PR. Mode "off" skips, "shadow"
 * records the report and comments nothing, "on" comments (created once,
 * updated on later runs).
 */
export async function runCodePrImpact(options: CodeImpactOptions): Promise<CodeImpactResult> {
  const env = options.env ?? process.env;
  const { codeStore, wikiStore, pr, codeRepo } = options;
  const meta = await readWikiMeta(wikiStore);
  const mode: ImpactMode = impactMode(meta.config, env.NODE_ENV === "production");
  if (mode === "off") return { status: "skipped", reason: "off" };
  const specs = await readSpecs(codeStore, pr, codeRepo.specPaths);
  if (specs.length === 0) return { status: "skipped", reason: "no_spec_changes" };
  const specErrors: SpecError[] = [];
  for (const spec of specs) {
    for (const error of spec.parsed.errors) specErrors.push({ file: spec.file, error });
  }
  const index = options.index ?? (await getImpactIndex(wikiStore));
  const items = mergeItems(
    specs.flatMap((spec) =>
      matchSpecEntities(
        index,
        REPO,
        spec.file,
        spec.parsed,
        diffOpenApi(parseOpenApi(spec.before, spec.file).entities, spec.parsed.entities),
      ),
    ),
  );
  if (mode === "shadow") {
    recordReport(impactDataDir(env), {
      mode: "shadow",
      path: `code-pr-${pr.number}`,
      trivial: false,
      items: items.map((item) => ({
        page: item.page,
        signals: ["code"],
        reason: item.reason,
        quote: item.quote,
        confidence: item.confidence,
        score: item.confidence,
      })),
      errors: specErrors.map((specError) => ({ page: specError.file, error: specError.error })),
      modelCalls: 0,
      changedSections: [],
      addedSections: [],
      removedSections: [],
    });
    return { status: "shadow", items: items.length, specErrors };
  }
  const client: GitClient = await codeStore.client();
  const created = await createOrUpdateComment(
    client,
    codeStore,
    pr.number,
    renderCodeComment(pr.number, codeRepo, items, specErrors),
  );
  return { status: "commented", created, items: items.length, specErrors };
}
