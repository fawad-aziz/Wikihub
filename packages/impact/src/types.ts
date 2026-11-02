/** Shared types for impact analysis (M25). Pure data, no I/O. */

export type EntityType = "endpoint" | "error" | "config" | "identifier" | "heading";

/** One extracted entity: what it is, where it lives, and where in the body. */
export interface Entity {
  type: EntityType;
  value: string;
  /** Page path relative to the repo root, e.g. "Orders-API.md". */
  page: string;
  /** Chunk id the occurrence belongs to; "" for the top chunk. */
  chunk: string;
  /** 1-based line number within the body (front matter excluded). */
  line: number;
}

/** A heading-delimited section of a page body. */
export interface Chunk {
  /** Slug of the heading, "" for content before the first heading. */
  id: string;
  /** Raw heading text (without the leading #s); "" for the top chunk. */
  heading: string;
  /** 1-based first body line (inclusive). */
  startLine: number;
  /** 1-based last body line (inclusive). */
  endLine: number;
  /** Chunk text, heading line included. */
  text: string;
}

/** A wiki page: path plus full markdown source (front matter included). */
export interface WikiPage {
  path: string;
  markdown: string;
}
