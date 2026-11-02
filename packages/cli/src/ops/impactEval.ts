/**
 * M31: impact evaluation harness and feedback report (IA-09, IA-10).
 * `evalGoldenSet` replays a golden set (change + expected affected pages)
 * through the real candidate + judge pipeline and scores micro precision
 * and recall; `feedbackReport` aggregates panel clicks per retrieval
 * signal by joining feedback.jsonl with reports.jsonl.
 */
import { readFileSync } from "node:fs";
import * as path from "node:path";
import {
  buildIndex,
  createSqliteIndex,
  diffSummary,
  findCandidates,
  judgeChange,
  type ImpactIndex,
} from "@wikihub/impact";
import type { WikiStore } from "@wikihub/storage";
import { UsageError } from "../args.js";
import { readWikiMeta, resolveRefInMeta } from "./common.js";
import { makeImpactProviders, type ImpactProviders } from "./localProviders.js";

/** One golden case: a page change and the pages expected to be affected. */
export interface GoldenChange {
  /** Page reference (path, title, or pageId). */
  path: string;
  /** Full markdown before the change. */
  before: string;
  /** Full markdown after the change. */
  after: string;
  /** Page references (path, title, or pageId) expected to be affected. */
  expected: string[];
}

/** Score for one replayed golden change. */
export interface EvalCaseResult {
  /** Canonical page path (without .md) of the changed page. */
  path: string;
  /** True when the diff is trivial and the judge was skipped. */
  trivial: boolean;
  predicted: string[];
  expected: string[];
  /** Expected and predicted. */
  hits: string[];
  /** Expected but not predicted. */
  misses: string[];
  /** Predicted but not expected. */
  falsePositives: string[];
}

export interface EvalResult {
  /** Micro precision: hits / predicted across the whole set (1 when nothing is predicted). */
  precision: number;
  /** Micro recall: hits / expected across the whole set (1 when nothing is expected). */
  recall: number;
  totals: { predicted: number; expected: number; hits: number };
  changes: EvalCaseResult[];
}

export interface EvalOptions {
  index?: ImpactIndex;
  providers?: ImpactProviders;
  /** Repo key inside the index (one wiki = one store; default "wiki"). */
  repo?: string;
  env?: NodeJS.ProcessEnv;
}

/** Loads and validates a golden set file (UsageError on any problem). */
export function loadGoldenFile(file: string): GoldenChange[] {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    throw new UsageError(`Cannot read golden file "${file}"`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new UsageError(`Golden file "${file}" is not valid JSON`);
  }
  const doc = parsed as { changes?: unknown };
  if (typeof parsed !== "object" || parsed === null || !Array.isArray(doc.changes)) {
    throw new UsageError("Golden file must be { changes: [...] }");
  }
  const changes: GoldenChange[] = [];
  for (const entry of doc.changes) {
    const c = entry as Record<string, unknown>;
    const ok =
      typeof c === "object" &&
      c !== null &&
      typeof c.path === "string" &&
      typeof c.before === "string" &&
      typeof c.after === "string" &&
      Array.isArray(c.expected) &&
      c.expected.every((e) => typeof e === "string");
    if (!ok) throw new UsageError("Each golden change needs path, before, after and expected[]");
    changes.push({
      path: c.path as string,
      before: c.before as string,
      after: c.after as string,
      expected: c.expected as string[],
    });
  }
  return changes;
}

const noMd = (page: string): string => page.replace(/\.md$/, "");

/** Runs candidate + judge for one golden change; [] for trivial diffs. */
async function predictedFor(
  change: GoldenChange,
  path: string,
  index: ImpactIndex,
  providers: ImpactProviders,
  repo: string,
): Promise<{ predicted: string[]; trivial: boolean }> {
  const diff = diffSummary(change.before, change.after);
  if (diff.trivial) return { predicted: [], trivial: true };
  const changeSpec = { repo, path: `${path}.md`, before: change.before, after: change.after };
  const candidates = await findCandidates(changeSpec, { index, embedder: providers.embedder });
  const judged = await judgeChange(changeSpec, candidates, { client: providers.llm, index });
  return {
    predicted: judged.verdicts
      .filter((verdict) => verdict.affected)
      .map((verdict) => noMd(verdict.page))
      .sort(),
    trivial: false,
  };
}

/** Replays the golden set through the pipeline and scores it. */
export async function evalGoldenSet(
  store: WikiStore,
  changes: GoldenChange[],
  options: EvalOptions = {},
): Promise<EvalResult> {
  const env = options.env ?? process.env;
  const meta = await readWikiMeta(store);
  const repo = options.repo ?? "wiki";
  let index = options.index;
  if (index === undefined) {
    index = createSqliteIndex(":memory:");
    await buildIndex(index, store, repo);
  }
  const providers = options.providers ?? makeImpactProviders(env);
  const results: EvalCaseResult[] = [];
  for (const change of changes) {
    const pagePath = resolveRefInMeta(meta, change.path);
    const { predicted, trivial } = await predictedFor(change, pagePath, index, providers, repo);
    const expected = change.expected.map((ref) => resolveRefInMeta(meta, ref)).sort();
    const expectedSet = new Set(expected);
    const predictedSet = new Set(predicted);
    results.push({
      path: pagePath,
      trivial,
      predicted,
      expected,
      hits: predicted.filter((p) => expectedSet.has(p)),
      misses: expected.filter((p) => !predictedSet.has(p)),
      falsePositives: predicted.filter((p) => !expectedSet.has(p)),
    });
  }
  const totals = results.reduce(
    (acc, r) => ({
      predicted: acc.predicted + r.predicted.length,
      expected: acc.expected + r.expected.length,
      hits: acc.hits + r.hits.length,
    }),
    { predicted: 0, expected: 0, hits: 0 },
  );
  return {
    precision: totals.predicted === 0 ? 1 : totals.hits / totals.predicted,
    recall: totals.expected === 0 ? 1 : totals.hits / totals.expected,
    totals,
    changes: results,
  };
}

/** One aggregated retrieval signal in the feedback report. */
export interface SignalStats {
  signal: string;
  total: number;
  useful: number;
  rate: number;
}

export interface FeedbackReport {
  /** Valid feedback lines. */
  entries: number;
  useful: number;
  notUseful: number;
  /** Clicks for which no report item (and thus no signals) was found. */
  unmatched: number;
  bySignal: SignalStats[];
}

/** Parses one .jsonl file; missing or malformed lines are skipped. */
function readJsonl(file: string): unknown[] {
  let raw: string;
  try {
    raw = readFileSync(file, "utf8");
  } catch {
    return [];
  }
  const out: unknown[] = [];
  for (const line of raw.split("\n")) {
    if (line.trim() === "") continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // skip a corrupted line
    }
  }
  return out;
}

/** Aggregates panel feedback per retrieval signal (IA-09). */
export function feedbackReport(dataDir: string): FeedbackReport {
  const signalsByKey = new Map<string, string[]>();
  for (const line of readJsonl(path.join(dataDir, "reports.jsonl"))) {
    const report = line as { path?: unknown; items?: unknown };
    if (typeof report !== "object" || report === null || typeof report.path !== "string") continue;
    for (const item of Array.isArray(report.items) ? report.items : []) {
      const it = item as { page?: unknown; signals?: unknown };
      if (typeof it?.page !== "string" || !Array.isArray(it.signals)) continue;
      signalsByKey.set(`${report.path}\u0000${it.page}`, it.signals);
    }
  }
  let useful = 0;
  let notUseful = 0;
  let unmatched = 0;
  const perSignal = new Map<string, { total: number; useful: number }>();
  for (const line of readJsonl(path.join(dataDir, "feedback.jsonl"))) {
    const entry = line as { ref?: unknown; candidate?: unknown; useful?: unknown };
    if (typeof entry?.ref !== "string" || typeof entry.candidate !== "string") continue;
    const signals = signalsByKey.get(`${noMd(entry.ref)}\u0000${entry.candidate}`);
    const isUseful = entry.useful === true;
    if (signals === undefined) {
      unmatched += 1;
    } else {
      for (const signal of signals) {
        const stats = perSignal.get(signal) ?? { total: 0, useful: 0 };
        stats.total += 1;
        if (isUseful) stats.useful += 1;
        perSignal.set(signal, stats);
      }
    }
    if (isUseful) useful += 1;
    else notUseful += 1;
  }
  const bySignal = [...perSignal.entries()]
    .map(([signal, s]) => ({
      signal,
      total: s.total,
      useful: s.useful,
      rate: s.total === 0 ? 0 : s.useful / s.total,
    }))
    .sort((a, b) => (a.signal < b.signal ? -1 : a.signal > b.signal ? 1 : 0));
  return { entries: useful + notUseful, useful, notUseful, unmatched, bySignal };
}
