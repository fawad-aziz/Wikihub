/** Identifier extractor: remaining inline-code identifiers (M25). */
import type { Entity } from "../types.js";
import { chunkByHeading, chunkForLine } from "../chunk.js";
import { collectCodeOccurrences } from "../occurrences.js";

const IDENTIFIER_RE = /^[A-Za-z_$][A-Za-z0-9_$:./*-]{0,119}$/;

export function isIdentifier(value: string): boolean {
  return IDENTIFIER_RE.test(value);
}

/** All code occurrences that match no higher-priority pattern (body input). */
export function extractIdentifiers(body: string, page: string): Entity[] {
  const chunks = chunkByHeading(body);
  return collectCodeOccurrences(body)
    .filter((occ) => isIdentifier(occ.value))
    .map((occ) => ({
      type: "identifier" as const,
      value: occ.value,
      page,
      chunk: chunkForLine(chunks, occ.line),
      line: occ.line,
    }));
}
