/**
 * M32: match changed OpenAPI spec entities against the wiki entity index.
 * Pure: only reads the index. A wiki page is affected when one of its
 * entities names an entity that was added to or removed from the spec.
 * Affected pages also carry the suggested `apis` front matter value: the
 * spec operations the page itself mentions as endpoints.
 */
import type { Entity, ImpactIndex } from "./types.js";
import type { OpenApiDiff, OpenApiEntity, OpenApiParseResult } from "./openapi.js";

/** One affected wiki page in a code-repo impact report. */
export interface SpecImpactItem {
  /** Canonical page path without .md. */
  page: string;
  /** Human-readable reason (one clause per matched spec entity). */
  reason: string;
  /** The spec entity value the page mentions. */
  quote: string;
  /** Constant: an exact entity match is the strongest signal we have. */
  confidence: number;
  /** Suggested `apis` front matter value for the page. */
  apis: string[];
}

const KIND_LABEL: Record<OpenApiEntity["kind"], string> = {
  operation: "operation",
  parameter: "parameter",
  schema: "schema",
  error: "error code",
};

const ENTITY_CONFIDENCE = 0.9;

/** Wiki entities that name one spec entity, by matching value format. */
function lookup(index: ImpactIndex, repo: string, entity: OpenApiEntity): Entity[] {
  switch (entity.kind) {
    case "operation":
      return index.queryEntities(repo, { type: "endpoint", value: entity.value });
    case "error":
      return index.queryEntities(repo, { type: "error", value: entity.value });
    default:
      return index.queryEntities(repo, { type: "identifier", value: entity.value });
  }
}

/** Endpoint values one wiki page mentions (for the `apis` suggestion). */
function endpointValues(index: ImpactIndex, repo: string, page: string): Set<string> {
  const row = index.getPage(repo, `${page}.md`);
  const values = new Set<string>();
  if (row !== null) {
    for (const entity of row.entities) if (entity.type === "endpoint") values.add(entity.value);
  }
  return values;
}

/**
 * Names the wiki pages affected by one spec change. Deterministic: pages
 * sorted by path, reasons in diff order (removed before added).
 */
export function matchSpecEntities(
  index: ImpactIndex,
  repo: string,
  file: string,
  spec: OpenApiParseResult,
  diff: OpenApiDiff,
): SpecImpactItem[] {
  const perPage = new Map<string, { reasons: string[]; quote: string }>();
  for (const direction of ["removed", "added"] as const) {
    for (const entity of diff[direction]) {
      for (const hit of lookup(index, repo, entity)) {
        const page = hit.page.replace(/\.md$/, "");
        const entry = perPage.get(page) ?? { reasons: [], quote: entity.value };
        entry.reasons.push(`${KIND_LABEL[entity.kind]} '${entity.value}' ${direction} in ${file}`);
        perPage.set(page, entry);
      }
    }
  }
  const items: SpecImpactItem[] = [];
  for (const [page, entry] of [...perPage.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const mentioned = endpointValues(index, repo, page);
    const apis = spec.entities
      .filter((entity) => entity.kind === "operation" && mentioned.has(entity.value))
      .map((entity) => entity.value)
      .sort();
    items.push({
      page,
      reason: entry.reasons.join("; "),
      quote: entry.quote,
      confidence: ENTITY_CONFIDENCE,
      apis,
    });
  }
  return items;
}
