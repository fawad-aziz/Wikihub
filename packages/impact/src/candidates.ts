/**
 * Candidate retrieval for a page change (M27). Combines entity, front
 * matter, graph (two hops) and fused vector/keyword search signals; every
 * candidate lists which signals found it.
 */
import { extractFrontMatter, parseFrontMatter } from "@wikihub/core";
import type { ImpactIndex } from "./types.js";
import { extractEntities } from "./extract/index.js";
import { deriveTitle } from "./analyzePage.js";
import type { Embedder, EmbeddingCache } from "./embedding.js";
import { createMemoryEmbeddingCache } from "./embedding.js";
import { vectorHits } from "./vectorSearch.js";
import { keywordHits } from "./keywordSearch.js";
import { rrfFuse } from "./rankFusion.js";

/** A change to one wiki page (M27+). */
export interface Change {
  repo: string;
  path: string;
  /** Previous markdown ("" when the page is new). */
  before: string;
  /** New markdown ("" when the page was deleted). */
  after: string;
}

/** One candidate affected page with the signals that found it. */
export interface Candidate {
  page: string;
  signals: string[];
  score: number;
}

export interface FindCandidatesOptions {
  index: ImpactIndex;
  embedder: Embedder;
  embeddingCache?: EmbeddingCache;
  /** Max candidates to return (default 20, matching the judge budget IA-05). */
  limit?: number;
}

const SIGNAL_WEIGHTS: Record<string, number> = {
  entity: 1.0,
  "front-matter": 0.8,
  "graph-1-hop": 0.6,
  "graph-2-hop": 0.4,
};

function fmValues(
  fm: Record<string, unknown> | null,
  title: string,
  baseName: string,
): Set<string> {
  const set = new Set<string>();
  const addScalar = (value: unknown): void => {
    if (typeof value === "string" && value.trim() !== "") set.add(value.trim().toLowerCase());
  };
  const addList = (value: unknown): void => {
    if (typeof value === "string") addScalar(value);
    else if (Array.isArray(value)) value.forEach(addScalar);
  };
  if (fm !== null) {
    addList(fm["apis"]);
    addList(fm["depends_on"]);
    addScalar(fm["component"]);
    addScalar(fm["owner"]);
  }
  addScalar(title);
  addScalar(baseName);
  return set;
}

function intersects(a: Set<string>, b: Set<string>): boolean {
  for (const value of a) if (b.has(value)) return true;
  return false;
}

/**
 * Finds the candidate pages a change may affect. The changed page itself is
 * never a candidate. Deterministic for a deterministic embedder.
 */
export async function findCandidates(
  change: Change,
  options: FindCandidatesOptions,
): Promise<Candidate[]> {
  const { index, embedder } = options;
  const cache = options.embeddingCache ?? createMemoryEmbeddingCache();
  const limit = options.limit ?? 20;
  const { repo, path, after } = change;

  const signals = new Map<string, Set<string>>();
  const searchScores = new Map<string, number>();
  const add = (page: string, signal: string): void => {
    if (page === path) return;
    const set = signals.get(page) ?? new Set<string>();
    set.add(signal);
    signals.set(page, set);
  };

  const changedEntities = extractEntities(after, path);
  const otherEntities = index.queryEntities(repo);

  const entityPages = new Map<string, Set<string>>();
  for (const entity of otherEntities) {
    if (entity.page === path) continue;
    const set = entityPages.get(entity.value) ?? new Set<string>();
    set.add(entity.page);
    entityPages.set(entity.value, set);
  }
  for (const entity of changedEntities) {
    for (const page of entityPages.get(entity.value) ?? []) add(page, "entity");
  }

  const selfFm = parseFrontMatter(extractFrontMatter(after).raw ?? "");
  const selfValues = fmValues(selfFm, deriveTitle(after, path), path.replace(/\.md$/, ""));
  for (const page of index.listPages(repo)) {
    const other = index.getPage(repo, page);
    if (other === null) continue;
    const otherValues = fmValues(other.frontmatter, other.title, page.replace(/\.md$/, ""));
    if (intersects(selfValues, otherValues)) add(page, "front-matter");
  }

  const selfNeighbors = index.neighbors(repo, path);
  const hop1 = new Set(
    [...selfNeighbors.outgoing, ...selfNeighbors.incoming].filter((p) => p !== path),
  );
  for (const page of hop1) add(page, "graph-1-hop");
  for (const page of hop1) {
    const neighbors = index.neighbors(repo, page);
    for (const next of [...neighbors.outgoing, ...neighbors.incoming]) {
      if (next !== path && !hop1.has(next)) add(next, "graph-2-hop");
    }
  }

  const terms = [...new Set(changedEntities.map((e) => e.value))];
  const vectorQuery = extractFrontMatter(after).body;
  const vector = await vectorHits(index, repo, vectorQuery, embedder, cache);
  const keyword = keywordHits(index, repo, terms);
  for (const [page, score] of rrfFuse([vector, keyword])) {
    if (page === path) continue;
    add(page, "search");
    searchScores.set(page, score);
  }

  const candidates: Candidate[] = [];
  for (const [page, pageSignals] of signals) {
    let score = 0;
    for (const signal of pageSignals) score += SIGNAL_WEIGHTS[signal] ?? 0;
    score += searchScores.get(page) ?? 0;
    candidates.push({
      page,
      signals: [...pageSignals].sort(),
      score: Math.round(score * 1e6) / 1e6,
    });
  }
  candidates.sort((a, b) => b.score - a.score || (a.page < b.page ? -1 : 1));
  return candidates.slice(0, limit);
}
