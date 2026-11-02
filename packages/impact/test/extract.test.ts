import { describe, it, expect } from "vitest";
import {
  extractEntities,
  extractEndpoints,
  extractErrorCodes,
  extractConfigKeys,
  extractIdentifiers,
  extractHeadings,
} from "../src/index.js";
import { readFixture } from "./fixtures.js";
import { extractFrontMatter } from "@wikihub/core";

const ORDERED = "Orders-API.md";
const DEPLOY = "Deployment.md";
const TROUBLE = "Troubleshooting.md";

function values(entities: Array<{ type: string; value: string }>): string[] {
  return entities.map((e) => e.value);
}

describe("extractEntities golden: Orders-API.md", () => {
  const entities = extractEntities(readFixture("Orders-API.md"), ORDERED);

  it("finds the planted endpoints with page, chunk and line", () => {
    expect(entities.filter((e) => e.type === "endpoint")).toEqual([
      {
        type: "endpoint",
        value: "GET /v1/orders/{id}",
        page: ORDERED,
        chunk: "orders-api",
        line: 3,
      },
      { type: "endpoint", value: "POST /v1/orders", page: ORDERED, chunk: "orders-api", line: 4 },
    ]);
  });

  it("finds the planted error code and ignores the prose look-alike", () => {
    expect(entities.filter((e) => e.type === "error")).toEqual([
      { type: "error", value: "ERR_SESSION_EXPIRED", page: ORDERED, chunk: "errors", line: 8 },
    ]);
    expect(values(entities)).not.toContain("ERR_TIMEOUT");
  });

  it("finds both planted config keys, once each", () => {
    expect(entities.filter((e) => e.type === "config")).toEqual([
      {
        type: "config",
        value: "orders.batch.size",
        page: ORDERED,
        chunk: "configuration",
        line: 13,
      },
      {
        type: "config",
        value: "ORDERS_MAX_BATCH",
        page: ORDERED,
        chunk: "configuration",
        line: 13,
      },
    ]);
  });

  it("finds the three headings as entities", () => {
    expect(entities.filter((e) => e.type === "heading")).toEqual([
      { type: "heading", value: "Orders API", page: ORDERED, chunk: "orders-api", line: 1 },
      { type: "heading", value: "Errors", page: ORDERED, chunk: "errors", line: 6 },
      { type: "heading", value: "Configuration", page: ORDERED, chunk: "configuration", line: 11 },
    ]);
  });

  it("ignores bare-prose look-alikes (no inline code)", () => {
    expect(values(entities)).not.toContain("GET /v1/orders");
    expect(values(entities)).not.toContain("orders.batch.size alone does not count");
    expect(entities).toHaveLength(8);
  });

  it("strips front matter before extraction (lines are body-relative)", () => {
    const body = extractFrontMatter(readFixture("Orders-API.md")).body;
    const withFm = extractEntities(`---\ntitle: X\n---\n${body}`, ORDERED);
    expect(withFm).toEqual(entities);
  });
});

describe("extractEntities golden: Deployment.md", () => {
  const entities = extractEntities(readFixture("Deployment.md"), DEPLOY);

  it("finds identifier, config and error on the first line", () => {
    const line3 = entities.filter((e) => e.line === 3);
    expect(line3).toEqual([
      { type: "identifier", value: "deploy:run", page: DEPLOY, chunk: "deployment", line: 3 },
      { type: "config", value: "pipeline.timeout.ms", page: DEPLOY, chunk: "deployment", line: 3 },
      { type: "error", value: "E4041", page: DEPLOY, chunk: "deployment", line: 3 },
    ]);
  });

  it("finds the rollout entities and does not double-count across chunks", () => {
    expect(entities.filter((e) => e.type === "identifier" || e.type === "config")).toEqual([
      { type: "identifier", value: "deploy:run", page: DEPLOY, chunk: "deployment", line: 3 },
      { type: "config", value: "pipeline.timeout.ms", page: DEPLOY, chunk: "deployment", line: 3 },
      { type: "identifier", value: "deploy:rollback", page: DEPLOY, chunk: "rollout", line: 7 },
      { type: "config", value: "pipeline.timeout.ms", page: DEPLOY, chunk: "rollout", line: 7 },
    ]);
  });

  it("does not treat fenced content as a heading or entity", () => {
    expect(values(entities)).not.toContain("# this line is inside a fence, not a heading");
    expect(entities).toHaveLength(8);
  });
});

describe("extractEntities golden: Troubleshooting.md", () => {
  const entities = extractEntities(readFixture("Troubleshooting.md"), TROUBLE);

  it("finds the warning error code in the Symptoms chunk", () => {
    expect(entities.filter((e) => e.type === "error")).toEqual([
      { type: "error", value: "WARN_RETRIES_EXHAUSTED", page: TROUBLE, chunk: "symptoms", line: 7 },
    ]);
  });

  it("does not extract link text as entities", () => {
    expect(values(entities)).not.toContain("Orders API](Orders-API.md");
    expect(entities.filter((e) => e.type === "heading")).toHaveLength(2);
  });
});

describe("individual extractors", () => {
  const ordersBody = readFixture("Orders-API.md").replace(/^---[\s\S]*?---\r?\n/, "");

  it("extractEndpoints matches only code-span endpoints", () => {
    const found = extractEndpoints(ordersBody, ORDERED);
    expect(values(found)).toEqual(["GET /v1/orders/{id}", "POST /v1/orders"]);
  });

  it("extractErrorCodes matches ERR_, HTTP_, WARN_ and E-codes", () => {
    const body =
      "`ERR_A_B` and `HTTP_500` and `WARN_XY` and `E4041` and `E99` in prose ERR_TIMEOUT";
    expect(values(extractErrorCodes(body, "p.md"))).toEqual([
      "ERR_A_B",
      "HTTP_500",
      "WARN_XY",
      "E4041",
    ]);
  });

  it("extractConfigKeys matches dotted and ALLCAPS keys", () => {
    const body = "`a.b.c`, `MAX_SIZE`, `API`, `e4041`, `orders.batch.size`";
    expect(values(extractConfigKeys(body, "p.md"))).toEqual([
      "a.b.c",
      "MAX_SIZE",
      "API",
      "orders.batch.size",
    ]);
  });

  it("extractIdentifiers matches every code span fitting the identifier pattern", () => {
    const body = "`deploy:run`, `getOrder`, `ERR_X_Y`, `a.b`";
    expect(values(extractIdentifiers(body, "p.md"))).toEqual([
      "deploy:run",
      "getOrder",
      "ERR_X_Y",
      "a.b",
    ]);
  });

  it("extractHeadings returns one heading entity per ATX heading", () => {
    const entities = extractHeadings(readFixture("Deployment.md"), DEPLOY);
    expect(entities).toEqual([
      { type: "heading", value: "Deployment", page: DEPLOY, chunk: "deployment", line: 1 },
      { type: "heading", value: "Rollout", page: DEPLOY, chunk: "rollout", line: 5 },
      { type: "heading", value: "Notes", page: DEPLOY, chunk: "notes", line: 9 },
    ]);
  });
});
