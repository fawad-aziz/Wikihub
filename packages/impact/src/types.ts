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

/** Derived data for one page, as stored in the impact index (M26). */
export interface IndexPage {
  repo: string;
  path: string;
  title: string;
  frontmatter: Record<string, unknown> | null;
  entities: Entity[];
  /** Unresolved internal link hrefs (deduped, sorted); resolved at query time. */
  rawLinks: string[];
  chunks: Chunk[];
}

/** Outgoing/incoming page links for one page (M26). */
export interface Neighbors {
  outgoing: string[];
  incoming: string[];
}

/** Optional filters for ImpactIndex.queryEntities (M26). */
export interface EntityQuery {
  type?: EntityType;
  /** Exact entity value. */
  value?: string;
}

/**
 * Impact index (M26, IA-02/IA-03). Every query is scoped to one repo so
 * permission filters can be applied at query time on every request.
 */
export interface ImpactIndex {
  upsertPage(page: IndexPage): void;
  removePage(repo: string, path: string): void;
  /** Paths currently indexed for a repo (sorted). */
  listPages(repo: string): string[];
  /** Full row for one page, or null when not indexed. */
  getPage(repo: string, path: string): IndexPage | null;
  /** Entities of one repo, optionally filtered by type and/or value. */
  queryEntities(repo: string, query?: EntityQuery): Entity[];
  /** Resolved outgoing/incoming links of one page. */
  neighbors(repo: string, path: string): Neighbors;
  /** Page paths whose title or body text contains the needle (case-insensitive). */
  search(repo: string, needle: string): string[];
  close(): void;
}
