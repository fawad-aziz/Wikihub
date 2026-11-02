// @vitest-environment node
// M32: OpenAPI parsing, spec diffing and wiki entity matching.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createSqliteIndex, extractEntities } from "../src/index.js";
import { matchSpecEntities } from "../src/codeImpact.js";
import { diffOpenApi, parseOpenApi } from "../src/openapi.js";
import type { OpenApiEntity } from "../src/openapi.js";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURES = join(here, "..", "..", "..", "fixtures", "openapi");
const ORDERS = readFileSync(join(FIXTURES, "orders.yaml"), "utf8");
const NO_LIMIT = readFileSync(join(FIXTURES, "orders-no-limit.yaml"), "utf8");
const BROKEN = readFileSync(join(FIXTURES, "broken.yaml"), "utf8");

function names(entities: OpenApiEntity[]): string[] {
  return entities.map((entity) => `${entity.kind}:${entity.value}`);
}

describe("parseOpenApi (M32)", () => {
  it("parses the YAML fixture into operations, parameters, schemas and error codes", () => {
    const parsed = parseOpenApi(ORDERS, "orders.yaml");
    expect(parsed.errors).toEqual([]);
    expect(names(parsed.entities)).toEqual([
      "error:E404",
      "error:E429",
      "operation:GET /v1/orders/{id}",
      "operation:POST /v1/orders/{id}",
      "parameter:id",
      "parameter:limit",
      "schema:Order",
      "schema:OrderList",
    ]);
    const operation = parsed.entities.find((entity) => entity.kind === "operation");
    expect(operation?.name).toBe("getOrdersId");
  });

  it("parses a JSON spec and drops parameters through $ref", () => {
    const spec = JSON.stringify({
      openapi: "3.0.3",
      paths: {
        "/v1/ping": {
          get: {
            operationId: "ping",
            parameters: [{ $ref: "#/components/parameters/Tenant" }],
            responses: { "200": { description: "ok" }, "500": { description: "boom" } },
          },
        },
      },
      components: { parameters: { Tenant: { name: "x-tenant", in: "header" } } },
    });
    const parsed = parseOpenApi(spec, "ping.json");
    expect(parsed.errors).toEqual([]);
    expect(names(parsed.entities)).toEqual([
      "error:E500",
      "operation:GET /v1/ping",
      "parameter:x-tenant",
    ]);
  });

  it("reports specs that fail to parse instead of ignoring them", () => {
    const parsed = parseOpenApi(BROKEN, "broken.yaml");
    expect(parsed.entities).toEqual([]);
    expect(parsed.errors).toHaveLength(1);
    expect(parsed.errors[0]).toContain("broken.yaml");
    const notAnObject = parseOpenApi("- just\n- a\n- list\n", "list.yaml");
    expect(notAnObject.errors).toHaveLength(1);
    expect(notAnObject.errors[0]).toContain("no paths");
  });

  it("treats an empty source as an empty spec with no errors", () => {
    expect(parseOpenApi("", "gone.yaml")).toEqual({ entities: [], errors: [] });
  });
});

describe("diffOpenApi (M32)", () => {
  it("reports the removed parameter when the limit disappears", () => {
    const diff = diffOpenApi(
      parseOpenApi(ORDERS, "orders.yaml").entities,
      parseOpenApi(NO_LIMIT, "orders-no-limit.yaml").entities,
    );
    expect(names(diff.removed)).toEqual(["parameter:limit"]);
    expect(diff.added).toEqual([]);
  });

  it("is empty when nothing changed", () => {
    const diff = diffOpenApi(
      parseOpenApi(ORDERS, "orders.yaml").entities,
      parseOpenApi(ORDERS, "orders.yaml").entities,
    );
    expect(diff).toEqual({ added: [], removed: [] });
  });
});

const API_PAGE =
  "# API Reference\n\nThe `GET /v1/orders/{id}` endpoint accepts a `limit` query parameter.\nWhen the client is throttled the API answers `E429`.\n";

describe("matchSpecEntities (M32)", () => {
  it("names the wiki pages that mention a removed parameter", () => {
    const index = createSqliteIndex(":memory:");
    index.upsertPage({
      repo: "wiki",
      path: "Api-Reference.md",
      title: "API Reference",
      frontmatter: null,
      entities: extractEntities(API_PAGE, "Api-Reference.md"),
      rawLinks: [],
      chunks: [],
    });
    const diff = diffOpenApi(
      parseOpenApi(ORDERS, "orders.yaml").entities,
      parseOpenApi(NO_LIMIT, "orders-no-limit.yaml").entities,
    );
    const items = matchSpecEntities(
      index,
      "wiki",
      "openapi/orders.yaml",
      parseOpenApi(NO_LIMIT, "orders-no-limit.yaml"),
      diff,
    );
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      page: "Api-Reference",
      quote: "limit",
      apis: ["GET /v1/orders/{id}"],
    });
    expect(items[0]!.reason).toContain("limit");
    expect(items[0]!.reason).toContain("removed");
    index.close();
  });

  it("returns nothing when no wiki entity matches the spec change", () => {
    const index = createSqliteIndex(":memory:");
    index.upsertPage({
      repo: "wiki",
      path: "Home.md",
      title: "Home",
      frontmatter: null,
      entities: extractEntities("# Home\n\nNothing technical here.\n", "Home.md"),
      rawLinks: [],
      chunks: [],
    });
    const diff = diffOpenApi(
      parseOpenApi(ORDERS, "orders.yaml").entities,
      parseOpenApi(NO_LIMIT, "orders-no-limit.yaml").entities,
    );
    expect(
      matchSpecEntities(
        index,
        "wiki",
        "openapi/orders.yaml",
        parseOpenApi(NO_LIMIT, "orders-no-limit.yaml"),
        diff,
      ),
    ).toEqual([]);
    index.close();
  });
});
