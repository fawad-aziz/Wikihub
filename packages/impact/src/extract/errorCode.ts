/** Error-code extractor: ERR_/HTTP_/WARN_ codes and E-codes (M25). */
import type { Entity } from "../types.js";
import { chunkByHeading, chunkForLine } from "../chunk.js";
import { collectCodeOccurrences } from "../occurrences.js";

const ERROR_RE = /^(ERR|HTTP|WARN)_[A-Z0-9_]{2,}$|^E\d{3,4}$/;

export function isErrorCode(value: string): boolean {
  return ERROR_RE.test(value);
}

/** All code occurrences that look like error codes (body input). */
export function extractErrorCodes(body: string, page: string): Entity[] {
  const chunks = chunkByHeading(body);
  return collectCodeOccurrences(body)
    .filter((occ) => isErrorCode(occ.value))
    .map((occ) => ({
      type: "error" as const,
      value: occ.value,
      page,
      chunk: chunkForLine(chunks, occ.line),
      line: occ.line,
    }));
}
