/**
 * SQLite implementation of ImpactIndex (M26). Uses the built-in node:sqlite
 * module (Node >= 22.5) - no new dependency. Disk access is the index's own
 * storage, per the PRD; `core`/`markdown` stay I/O-free.
 */
import { createRequire } from "node:module";
import type { DatabaseSync } from "node:sqlite";

const require = createRequire(import.meta.url);
// node:sqlite is not listed in module.builtinModules, so vite's resolver
// cannot externalize a static value import; load it natively instead (M26).
// The type-only import above is erased at compile time.
const sqlite = require("node:sqlite") as typeof import("node:sqlite");
import type {
  Entity,
  EntityQuery,
  EntityType,
  ImpactIndex,
  IndexPage,
  Neighbors,
} from "./types.js";
import { resolveTarget } from "./linkGraph.js";

const SCHEMA = `
CREATE TABLE IF NOT EXISTS pages (
  repo TEXT NOT NULL,
  path TEXT NOT NULL,
  title TEXT NOT NULL,
  frontmatter TEXT NOT NULL,
  entities TEXT NOT NULL,
  raw_links TEXT NOT NULL,
  chunks TEXT NOT NULL,
  PRIMARY KEY (repo, path)
);
CREATE TABLE IF NOT EXISTS entities (
  repo TEXT NOT NULL,
  path TEXT NOT NULL,
  type TEXT NOT NULL,
  value TEXT NOT NULL,
  chunk TEXT NOT NULL,
  line INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_entities_lookup ON entities (repo, type, value);
`;

interface PageRow {
  path: string;
  title: string;
  raw_links: string;
  chunks: string;
}

export class SqliteIndex implements ImpactIndex {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    db.exec(SCHEMA);
  }

  upsertPage(page: IndexPage): void {
    this.db.exec("BEGIN");
    try {
      this.db.prepare("DELETE FROM pages WHERE repo = ? AND path = ?").run(page.repo, page.path);
      this.db.prepare("DELETE FROM entities WHERE repo = ? AND path = ?").run(page.repo, page.path);
      this.db
        .prepare(
          "INSERT INTO pages (repo, path, title, frontmatter, entities, raw_links, chunks) VALUES (?, ?, ?, ?, ?, ?, ?)",
        )
        .run(
          page.repo,
          page.path,
          page.title,
          JSON.stringify(page.frontmatter ?? null),
          JSON.stringify(page.entities),
          JSON.stringify(page.rawLinks),
          JSON.stringify(page.chunks),
        );
      const insert = this.db.prepare(
        "INSERT INTO entities (repo, path, type, value, chunk, line) VALUES (?, ?, ?, ?, ?, ?)",
      );
      for (const entity of page.entities) {
        insert.run(page.repo, page.path, entity.type, entity.value, entity.chunk, entity.line);
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }

  removePage(repo: string, path: string): void {
    this.db.prepare("DELETE FROM pages WHERE repo = ? AND path = ?").run(repo, path);
    this.db.prepare("DELETE FROM entities WHERE repo = ? AND path = ?").run(repo, path);
  }

  listPages(repo: string): string[] {
    const rows = this.db.prepare("SELECT path FROM pages WHERE repo = ? ORDER BY path").all(repo);
    return rows.map((row) => (row as { path: string }).path);
  }

  getPage(repo: string, path: string): IndexPage | null {
    const row = this.db
      .prepare(
        "SELECT path, title, frontmatter, entities, raw_links, chunks FROM pages WHERE repo = ? AND path = ?",
      )
      .get(repo, path) as
      | {
          path: string;
          title: string;
          frontmatter: string;
          entities: string;
          raw_links: string;
          chunks: string;
        }
      | undefined;
    if (row === undefined) return null;
    return {
      repo,
      path: row.path,
      title: row.title,
      frontmatter: JSON.parse(row.frontmatter) as Record<string, unknown> | null,
      entities: JSON.parse(row.entities) as Entity[],
      rawLinks: JSON.parse(row.raw_links) as string[],
      chunks: JSON.parse(row.chunks) as import("./types.js").Chunk[],
    };
  }

  queryEntities(repo: string, query: EntityQuery = {}): Entity[] {
    const clauses = ["repo = ?"];
    const params: Array<string | number> = [repo];
    if (query.type !== undefined) {
      clauses.push("type = ?");
      params.push(query.type);
    }
    if (query.value !== undefined) {
      clauses.push("value = ?");
      params.push(query.value);
    }
    const sql = `SELECT path, type, value, chunk, line FROM entities
      WHERE ${clauses.join(" AND ")} ORDER BY path, line, type, value`;
    const rows = this.db.prepare(sql).all(...params) as Array<{
      path: string;
      type: string;
      value: string;
      chunk: string;
      line: number;
    }>;
    return rows.map((row) => ({
      type: row.type as EntityType,
      value: row.value,
      page: row.path,
      chunk: row.chunk,
      line: row.line,
    }));
  }

  neighbors(repo: string, path: string): Neighbors {
    const rows = this.db
      .prepare("SELECT path, raw_links FROM pages WHERE repo = ?")
      .all(repo) as Array<{ path: string; raw_links: string }>;
    const known = new Set(rows.map((row) => row.path));
    const resolve = (href: string, from: string) => resolveTarget(href, from, known);
    const outgoing: string[] = [];
    for (const row of rows) {
      if (row.path !== path) continue;
      for (const href of JSON.parse(row.raw_links) as string[]) {
        const target = resolve(href, row.path);
        if (target !== null && target !== path && !outgoing.includes(target)) outgoing.push(target);
      }
      break;
    }
    const incoming: string[] = [];
    for (const row of rows) {
      if (row.path === path) continue;
      for (const href of JSON.parse(row.raw_links) as string[]) {
        if (resolve(href, row.path) === path) {
          incoming.push(row.path);
          break;
        }
      }
    }
    return { outgoing: outgoing.sort(), incoming: incoming.sort() };
  }

  search(repo: string, needle: string): string[] {
    const wanted = needle.toLowerCase();
    const rows = this.db
      .prepare("SELECT path, title, chunks FROM pages WHERE repo = ?")
      .all(repo) as PageRow[];
    const out: string[] = [];
    for (const row of rows) {
      const chunks = JSON.parse(row.chunks) as Array<{ text: string }>;
      const inTitle = row.title.toLowerCase().includes(wanted);
      const inBody = chunks.some((chunk) => chunk.text.toLowerCase().includes(wanted));
      if (inTitle || inBody) out.push(row.path);
    }
    return out.sort();
  }

  close(): void {
    this.db.close();
  }
}

/** Opens (or creates) a SQLite-backed impact index; ":memory:" for tests. */
export function createSqliteIndex(filename: string): ImpactIndex {
  return new SqliteIndex(new sqlite.DatabaseSync(filename));
}
