/**
 * Shared contract suite for ImpactIndex implementations (M26). Any
 * implementation must pass these tests: call runIndexContract with a factory.
 */
import { describe, expect, it } from "vitest";
import type { ImpactIndex } from "./types.js";
import { analyzePage } from "./analyzePage.js";

const REPO_A = "team/wiki-a";
const REPO_B = "team/wiki-b";

const ORDERS_MD = [
  "---",
  "title: Orders",
  "apis: /v1/orders",
  "---",
  "# Orders",
  "",
  "Call `GET /v1/orders` and watch `orders.batch.size`.",
  "",
  "See the [Guide](Guide.md) for details.",
  "",
].join("\n");

const GUIDE_MD = ["# Guide", "", "Set `orders.batch.size` before rollout.", ""].join("\n");
const SECRET_MD = ["# Secret", "", "Only `ERR_ONLY_B` lives here.", ""].join("\n");

function seed(index: ImpactIndex): void {
  index.upsertPage(analyzePage(REPO_A, "Orders.md", ORDERS_MD));
  index.upsertPage(analyzePage(REPO_A, "Guide.md", GUIDE_MD));
  index.upsertPage(analyzePage(REPO_B, "Secret.md", SECRET_MD));
}

export function runIndexContract(createIndex: () => ImpactIndex): void {
  describe("impact index contract", () => {
    it("stores and queries entities by type and value", () => {
      const index = createIndex();
      seed(index);
      expect(
        index
          .queryEntities(REPO_A)
          .map((e) => `${e.type}:${e.value}`)
          .sort(),
      ).toEqual([
        "config:orders.batch.size",
        "config:orders.batch.size",
        "endpoint:GET /v1/orders",
        "heading:Guide",
        "heading:Orders",
      ]);
      expect(index.queryEntities(REPO_A, { type: "endpoint" })).toHaveLength(1);
      const byValue = index.queryEntities(REPO_A, { value: "orders.batch.size" });
      expect(byValue).toHaveLength(2);
      expect(byValue.map((e) => e.page).sort()).toEqual(["Guide.md", "Orders.md"]);
      index.close();
    });

    it("upsert replaces the previous version of a page", () => {
      const index = createIndex();
      seed(index);
      index.upsertPage(analyzePage(REPO_A, "Guide.md", "# Guide\n\nNow `guide.limit`.\n"));
      expect(index.queryEntities(REPO_A, { value: "orders.batch.size" })).toHaveLength(1);
      expect(index.queryEntities(REPO_A, { value: "guide.limit" })).toHaveLength(1);
      index.close();
    });

    it("removePage drops the page and its entities", () => {
      const index = createIndex();
      seed(index);
      index.removePage(REPO_A, "Guide.md");
      expect(index.listPages(REPO_A)).toEqual(["Orders.md"]);
      expect(index.queryEntities(REPO_A, { value: "orders.batch.size" })).toHaveLength(1);
      index.close();
    });

    it("getPage returns the stored row, or null when absent", () => {
      const index = createIndex();
      seed(index);
      const page = index.getPage(REPO_A, "Orders.md");
      expect(page).not.toBeNull();
      expect(page!.title).toBe("Orders");
      expect(page!.frontmatter).toEqual({ title: "Orders", apis: "/v1/orders" });
      expect(page!.rawLinks).toEqual(["Guide.md"]);
      expect(page!.chunks.map((c) => c.id)).toEqual(["orders"]);
      expect(index.getPage(REPO_A, "Missing.md")).toBeNull();
      index.close();
    });

    it("reports outgoing and incoming links", () => {
      const index = createIndex();
      seed(index);
      expect(index.neighbors(REPO_A, "Orders.md")).toEqual({
        outgoing: ["Guide.md"],
        incoming: [],
      });
      expect(index.neighbors(REPO_A, "Guide.md")).toEqual({
        outgoing: [],
        incoming: ["Orders.md"],
      });
      expect(index.neighbors(REPO_A, "Missing.md")).toEqual({ outgoing: [], incoming: [] });
      index.close();
    });

    it("searches titles and body text case-insensitively", () => {
      const index = createIndex();
      seed(index);
      expect(index.search(REPO_A, "BATCH")).toEqual(["Guide.md", "Orders.md"]);
      expect(index.search(REPO_A, "orders")).toEqual(["Guide.md", "Orders.md"]);
      expect(index.search(REPO_A, "absent")).toEqual([]);
      index.close();
    });

    it("never returns data from another repo (IA-03 query-time scoping)", () => {
      const index = createIndex();
      seed(index);
      const asReaderOfA = index.queryEntities(REPO_A);
      expect(asReaderOfA.every((e) => e.page !== "Secret.md")).toBe(true);
      expect(asReaderOfA.some((e) => e.value === "ERR_ONLY_B")).toBe(false);
      expect(index.search(REPO_A, "ERR_ONLY_B")).toEqual([]);
      expect(index.neighbors(REPO_A, "Orders.md").incoming).not.toContain("Secret.md");
      expect(index.listPages(REPO_B)).toEqual(["Secret.md"]);
      index.close();
    });
  });
}
