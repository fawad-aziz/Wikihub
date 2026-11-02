/**
 * Diff-aware judge (M28, IA-04 to IA-06, IA-08). Each candidate is judged
 * with only the changed page and that candidate's chunks; answers must be
 * strict JSON carrying a verbatim quote from the candidate page. Results
 * are cached by diff hash + candidate content hash (IA-05), a change with
 * a trivial diff makes zero model calls (IA-04), and at most `budget`
 * candidates are judged per change.
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { Change, Candidate } from "./candidates.js";
import type { ImpactIndex, IndexPage } from "./types.js";
import { hashText } from "./embedding.js";
import { diffSummary } from "./diffSummary.js";
import type { DiffSummary } from "./diffSummary.js";
import type { LlmClient, LlmMessage } from "./llm.js";

/** Version of the prompt file used by default. */
export const JUDGE_PROMPT_VERSION = "v1";

/** One judged candidate; the quote is its evidence (IA-06). */
export interface JudgeVerdict {
  page: string;
  affected: boolean;
  reason: string;
  /** Exact passage from the candidate page's chunk text. */
  quote: string;
  /** 0..1. */
  confidence: number;
}

/** A candidate the judge could not decide (e.g. invalid JSON). */
export interface JudgeError {
  page: string;
  error: string;
}

export interface JudgeResult {
  /** True when the diff was trivial and the judge was skipped (IA-04). */
  trivial: boolean;
  verdicts: JudgeVerdict[];
  errors: JudgeError[];
  modelCalls: number;
}

/** Cache keyed by diff hash + candidate content hash (IA-05). */
export interface JudgeCache {
  get(key: string): JudgeVerdict | undefined;
  set(key: string, verdict: JudgeVerdict): void;
}

export function createMemoryJudgeCache(): JudgeCache {
  const map = new Map<string, JudgeVerdict>();
  return {
    get: (key) => map.get(key),
    set: (key, verdict) => void map.set(key, verdict),
  };
}

/** Loads a versioned prompt file shipped with the package. */
export async function loadJudgePrompt(version: string = JUDGE_PROMPT_VERSION): Promise<string> {
  const url = new URL(`../prompts/judge-${version}.md`, import.meta.url);
  return readFile(fileURLToPath(url), "utf8");
}

/** Content hash of one indexed page; stands in for the commit SHA (IA-05). */
export function candidateSha(page: IndexPage): string {
  const parts = [
    page.title,
    JSON.stringify(page.frontmatter),
    ...page.chunks.map((c) => `${c.id}:${c.text}`),
    ...page.rawLinks,
  ];
  return hashText(parts.join("\u0000"));
}

/** Cache key for one (change, candidate) pair (IA-05). */
export function judgeCacheKey(diffHash: string, sha: string): string {
  return hashText(`${diffHash}\u0000${sha}`);
}

interface RawVerdict {
  affected: boolean;
  reason: string;
  quote: string;
  confidence: number;
}

/** Parses the strict JSON contract; null when the shape is wrong. */
export function parseVerdict(raw: string, page: string): JudgeVerdict | null {
  let text = raw.trim();
  if (text.startsWith("```")) {
    text = text
      .replace(/^```[a-z]*\n/i, "")
      .replace(/```$/s, "")
      .trim();
  }
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof data !== "object" || data === null) return null;
  const d = data as Partial<RawVerdict>;
  const affected = d.affected;
  const reason = d.reason;
  const quote = d.quote;
  const confidence = d.confidence;
  const valid =
    typeof affected === "boolean" &&
    typeof reason === "string" &&
    typeof quote === "string" &&
    typeof confidence === "number" &&
    !Number.isNaN(confidence) &&
    confidence >= 0 &&
    confidence <= 1;
  if (!valid) return null;
  return { page, affected, reason, quote, confidence };
}

function buildUserMessage(change: Change, diff: DiffSummary, candidate: IndexPage): string {
  return JSON.stringify({
    changedPage: { path: change.path, before: change.before, after: change.after },
    diff: {
      changedSections: diff.changedSections,
      addedSections: diff.addedSections,
      removedSections: diff.removedSections,
    },
    candidate: {
      path: candidate.path,
      title: candidate.title,
      sections: candidate.chunks.map((c) => ({ heading: c.heading, text: c.text })),
    },
  });
}

/**
 * One candidate against the model: strict JSON, one retry on invalid
 * answers, and answers without verbatim evidence are discarded.
 */
async function judgeOne(
  client: LlmClient,
  prompt: string,
  change: Change,
  diff: DiffSummary,
  page: IndexPage,
  onCall: () => void,
  log?: (entry: { page: string; attempt: number; response: string }) => void,
): Promise<{ verdict: JudgeVerdict | null; error: string | null }> {
  const messages: LlmMessage[] = [
    { role: "system", content: prompt },
    { role: "user", content: buildUserMessage(change, diff, page) },
  ];
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.complete(messages);
    onCall();
    log?.({ page: page.path, attempt: attempt + 1, response });
    const verdict = parseVerdict(response, page.path);
    if (verdict === null) {
      if (attempt === 1) return { verdict: null, error: "invalid JSON after 1 retry" };
      continue;
    }
    if (verdict.affected) {
      const haystack = page.chunks.map((c) => c.text).join("\n");
      if (!haystack.includes(verdict.quote)) return { verdict: null, error: null };
    }
    return { verdict, error: null };
  }
  return { verdict: null, error: "invalid JSON after 1 retry" };
}

export interface JudgeOptions {
  client: LlmClient;
  index: ImpactIndex;
  cache?: JudgeCache;
  /** Max candidates judged per change (IA-05, default 20). */
  budget?: number;
  /** Prompt override; defaults to the versioned prompt file. */
  prompt?: string;
  /** Observability hook: one entry per model call, never the page bodies. */
  log?: (entry: { page: string; attempt: number; response: string }) => void;
}

/** Judges the candidates for one change; trivial diffs skip the model. */
export async function judgeChange(
  change: Change,
  candidates: Candidate[],
  options: JudgeOptions,
): Promise<JudgeResult> {
  const diff = diffSummary(change.before, change.after);
  if (diff.trivial) {
    return { trivial: true, verdicts: [], errors: [], modelCalls: 0 };
  }
  const cache = options.cache ?? createMemoryJudgeCache();
  const prompt = options.prompt ?? (await loadJudgePrompt());
  const verdicts: JudgeVerdict[] = [];
  const errors: JudgeError[] = [];
  let modelCalls = 0;

  for (const candidate of candidates.slice(0, options.budget ?? 20)) {
    const page = options.index.getPage(change.repo, candidate.page);
    if (page === null) continue;
    const key = judgeCacheKey(diff.hash, candidateSha(page));
    const cached = cache.get(key);
    if (cached !== undefined) {
      verdicts.push(cached);
      continue;
    }
    const outcome = await judgeOne(
      options.client,
      prompt,
      change,
      diff,
      page,
      () => {
        modelCalls += 1;
      },
      options.log,
    );
    if (outcome.verdict !== null) {
      cache.set(key, outcome.verdict);
      verdicts.push(outcome.verdict);
    }
    if (outcome.error !== null) {
      errors.push({ page: page.path, error: outcome.error });
    }
  }
  return { trivial: false, verdicts, errors, modelCalls };
}
