/** Config-key extractor: dotted keys and ALLCAPS constants (M25). */
import type { Entity } from "../types.js";
import { chunkByHeading, chunkForLine } from "../chunk.js";
import { collectCodeOccurrences } from "../occurrences.js";

const DOTTED_RE = /^[A-Za-z_][\w]*(?:\.[A-Za-z_][\w]*)+$/;
const CAPS_RE = /^[A-Z][A-Z0-9_]{2,}$/;

export function isConfigKey(value: string): boolean {
  return DOTTED_RE.test(value) || CAPS_RE.test(value);
}

/** All code occurrences that look like config keys (body input). */
export function extractConfigKeys(body: string, page: string): Entity[] {
  const chunks = chunkByHeading(body);
  return collectCodeOccurrences(body)
    .filter((occ) => isConfigKey(occ.value))
    .map((occ) => ({
      type: "config" as const,
      value: occ.value,
      page,
      chunk: chunkForLine(chunks, occ.line),
      line: occ.line,
    }));
}
