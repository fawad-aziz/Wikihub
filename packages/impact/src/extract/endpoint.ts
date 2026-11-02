/** Endpoint extractor: `GET /v1/orders/{id}`-style spans (M25). */
import type { Entity } from "../types.js";
import { chunkByHeading, chunkForLine } from "../chunk.js";
import { collectCodeOccurrences } from "../occurrences.js";

const ENDPOINT_RE = /^(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) (\/[\w./{}-]+)$/;

export function isEndpoint(value: string): boolean {
  return ENDPOINT_RE.test(value);
}

/** All code occurrences that look like "METHOD /path" (body input). */
export function extractEndpoints(body: string, page: string): Entity[] {
  const chunks = chunkByHeading(body);
  return collectCodeOccurrences(body)
    .filter((occ) => isEndpoint(occ.value))
    .map((occ) => ({
      type: "endpoint" as const,
      value: occ.value,
      page,
      chunk: chunkForLine(chunks, occ.line),
      line: occ.line,
    }));
}
