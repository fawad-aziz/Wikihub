import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createSqliteIndex } from "../src/sqliteIndex.js";
import { runIndexContract } from "../src/contract.js";
import { analyzePage } from "../src/analyzePage.js";

runIndexContract(() => createSqliteIndex(":memory:"));

describe("SqliteIndex persistence", () => {
  it("survives close and reopen on a file database", () => {
    const dir = mkdtempSync(join(tmpdir(), "wikihub-impact-"));
    try {
      const file = join(dir, "impact.db");
      const first = createSqliteIndex(file);
      first.upsertPage(analyzePage("team/wiki-a", "Page.md", "# Page\n\n`orders.batch.size`\n"));
      first.close();
      const second = createSqliteIndex(file);
      expect(second.listPages("team/wiki-a")).toEqual(["Page.md"]);
      expect(second.queryEntities("team/wiki-a", { value: "orders.batch.size" })).toEqual([
        { type: "config", value: "orders.batch.size", page: "Page.md", chunk: "page", line: 3 },
      ]);
      second.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
