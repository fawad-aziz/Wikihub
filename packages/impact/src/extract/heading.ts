/** Heading extractor: one heading entity per ATX heading (M25). */
import type { Entity } from "../types.js";
import { chunkByHeading } from "../chunk.js";

/** All headings of a body as entities (body input). */
export function extractHeadings(body: string, page: string): Entity[] {
  return chunkByHeading(body)
    .filter((chunk) => chunk.id !== "")
    .map((chunk) => ({
      type: "heading" as const,
      value: chunk.heading,
      page,
      chunk: chunk.id,
      line: chunk.startLine,
    }));
}
