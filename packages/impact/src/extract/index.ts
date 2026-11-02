/**
 * Combined entity extraction (M25). Each code occurrence is claimed by the
 * highest-priority pattern (endpoint > error > config > identifier), so a
 * value is never double-counted. Output is deterministic: line, then
 * position in line (headings first), then value.
 */
import { extractFrontMatter } from "@wikihub/core";
import type { Entity, EntityType } from "../types.js";
import { chunkByHeading, chunkForLine } from "../chunk.js";
import { collectCodeOccurrences } from "../occurrences.js";
import { isEndpoint } from "./endpoint.js";
import { isErrorCode } from "./errorCode.js";
import { isConfigKey } from "./config.js";
import { isIdentifier } from "./identifier.js";
import { extractHeadings } from "./heading.js";

/** Highest-priority type claiming this value, or null. */
export function classifyOccurrence(value: string): Exclude<EntityType, "heading"> | null {
  if (isEndpoint(value)) return "endpoint";
  if (isErrorCode(value)) return "error";
  if (isConfigKey(value)) return "config";
  if (isIdentifier(value)) return "identifier";
  return null;
}

interface SortKey {
  entity: Entity;
  order: number;
}

function compareStable(a: SortKey, b: SortKey): number {
  if (a.entity.line !== b.entity.line) return a.entity.line - b.entity.line;
  if (a.order !== b.order) return a.order - b.order;
  if (a.entity.value < b.entity.value) return -1;
  if (a.entity.value > b.entity.value) return 1;
  return 0;
}

function codeEntities(body: string, page: string, chunkOf: (line: number) => string): SortKey[] {
  const out: SortKey[] = [];
  for (const occ of collectCodeOccurrences(body)) {
    const type = classifyOccurrence(occ.value);
    if (type === null) continue;
    out.push({
      entity: { type, value: occ.value, page, chunk: chunkOf(occ.line), line: occ.line },
      order: occ.index + 1,
    });
  }
  return out;
}

/** Extracts all entities from a full page source (front matter stripped). */
export function extractEntities(source: string, page: string): Entity[] {
  const { body } = extractFrontMatter(source);
  const chunks = chunkByHeading(body);
  const keys: SortKey[] = [
    ...extractHeadings(body, page).map((entity) => ({ entity, order: 0 })),
    ...codeEntities(body, page, (line) => chunkForLine(chunks, line)),
  ];
  keys.sort(compareStable);
  return keys.map((key) => key.entity);
}
