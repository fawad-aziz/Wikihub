/**
 * Impact report pipeline shared by the CLI and the web editor (M29, IA-06).
 * Resolves the change, retrieves candidates, judges them, and - in shadow
 * mode - records the report on disk without showing it.
 */
import { appendFileSync, mkdirSync } from "node:fs";
import * as path from "node:path";
import {
  buildIndex,
  createSqliteIndex,
  diffSummary,
  findCandidates,
  judgeChange,
  type Candidate,
  type ImpactIndex,
  type JudgeError,
} from "@wikihub/impact";
import type { WikiStore } from "@wikihub/storage";
import { readWikiMeta, resolveRefInMeta } from "./common.js";
import { makeImpactProviders, type ImpactProviders } from "./localProviders.js";

/** Per-wiki impact setting: show nothing, record silently, or show in UI. */
export type ImpactMode = "off" | "shadow" | "on";

/** One affected page in a report, with its evidence and retrieval signals. */
export interface ImpactItem {
  page: string;
  signals: string[];
  reason: string;
  quote: string;
  confidence: number;
  score: number;
}

export interface ImpactReport {
  mode: ImpactMode;
  /** Page path (without .md) the change is about. */
  path: string;
  trivial: boolean;
  items: ImpactItem[];
  errors: JudgeError[];
  modelCalls: number;
  changedSections: string[];
  addedSections: string[];
  removedSections: string[];
}

export interface ImpactOptions {
  /** Page path, title, or pageId. */
  path: string;
  /** CLI mode: compare the current content against this ref. */
  fromRef?: string;
  /** Editor mode: before = HEAD content, after = this draft. */
  draft?: string;
  mode?: ImpactMode;
  /** Where shadow-mode reports and feedback are appended. */
  dataDir?: string;
  index?: ImpactIndex;
  providers?: ImpactProviders;
  /** Repo key inside the index (one wiki = one store; defaults to "wiki"). */
  repo?: string;
  env?: NodeJS.ProcessEnv;
}

export interface ImpactOutcome {
  report: ImpactReport;
  /** True when shadow mode stored the full report on disk. */
  recorded: boolean;
}

/** The wiki's impact mode: the config value wins, else the environment default. */
export function impactMode(
  config: Record<string, unknown> | null,
  isProduction: boolean,
): ImpactMode {
  const value = config?.["impact"];
  if (value === "off" || value === "shadow" || value === "on") return value;
  return isProduction ? "shadow" : "on";
}

/** Appends one report as a JSON line (shadow mode, IA-09). */
export function recordReport(dataDir: string, report: ImpactReport): void {
  mkdirSync(dataDir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), ...report });
  appendFileSync(path.join(dataDir, "reports.jsonl"), `${line}\n`, "utf8");
}

/** Appends one panel feedback click (Useful / Not useful, IA-09). */
export function recordFeedback(
  dataDir: string,
  entry: { ref: string; candidate: string; quote: string; useful: boolean },
): void {
  mkdirSync(dataDir, { recursive: true });
  const line = JSON.stringify({ ts: new Date().toISOString(), ...entry });
  appendFileSync(path.join(dataDir, "feedback.jsonl"), `${line}\n`, "utf8");
}

/** The "before" side of a CLI-mode change: fromRef or the previous commit. */
async function beforeOf(
  store: WikiStore,
  file: string,
  fromRef: string | undefined,
): Promise<string> {
  if (fromRef !== undefined) return (await store.readFileAt(file, fromRef)) ?? "";
  const history = await store.log({ path: file, limit: 2 });
  const previous = history[1]?.sha;
  return previous !== undefined ? ((await store.readFileAt(file, previous)) ?? "") : "";
}

/** Runs the candidate + judge pipeline for one page change. */
export async function opImpact(store: WikiStore, options: ImpactOptions): Promise<ImpactOutcome> {
  const env = options.env ?? process.env;
  const meta = await readWikiMeta(store);
  const pagePath = resolveRefInMeta(meta, options.path);
  const file = `${pagePath}.md`;
  const head = await store.readFile(file);
  const draft = options.draft;
  const after = draft !== undefined ? draft : head.content;
  const before = draft !== undefined ? head.content : await beforeOf(store, file, options.fromRef);
  const mode = options.mode ?? impactMode(meta.config, env.NODE_ENV === "production");
  if (mode === "off") {
    const report: ImpactReport = {
      mode,
      path: pagePath,
      trivial: false,
      items: [],
      errors: [],
      modelCalls: 0,
      changedSections: [],
      addedSections: [],
      removedSections: [],
    };
    return { report, recorded: false };
  }
  const diff = diffSummary(before, after);
  const repo = options.repo ?? "wiki";
  let index = options.index;
  if (index === undefined) {
    index = createSqliteIndex(":memory:");
    await buildIndex(index, store, repo);
  }
  const providers = options.providers ?? makeImpactProviders(env);
  const change = { repo, path: file, before, after };
  const candidates = await findCandidates(change, { index, embedder: providers.embedder });
  const judged = await judgeChange(change, candidates, { client: providers.llm, index });
  const signalsOf = new Map<string, Candidate>(candidates.map((c) => [c.page, c]));
  const items: ImpactItem[] = judged.verdicts
    .filter((verdict) => verdict.affected)
    .map((verdict) => {
      const candidate = signalsOf.get(verdict.page);
      return {
        page: verdict.page,
        signals: candidate?.signals ?? [],
        reason: verdict.reason,
        quote: verdict.quote,
        confidence: verdict.confidence,
        score: candidate?.score ?? 0,
      };
    })
    .sort((a, b) => b.confidence - a.confidence || a.page.localeCompare(b.page));
  const report: ImpactReport = {
    mode,
    path: pagePath,
    trivial: diff.trivial,
    items,
    errors: judged.errors,
    modelCalls: judged.modelCalls,
    changedSections: diff.changedSections,
    addedSections: diff.addedSections,
    removedSections: diff.removedSections,
  };
  if (mode === "shadow") {
    const dataDir =
      options.dataDir ?? env.WIKIHUB_IMPACT_DATA ?? path.join(process.cwd(), ".wikihub-impact");
    recordReport(dataDir, report);
    return { report: { ...report, items: [] }, recorded: true };
  }
  return { report, recorded: false };
}
