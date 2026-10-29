import { describe, it, expect } from "vitest";
import { conflict, forbidden, invalidTitle, notFound, rateLimited } from "@wikihub/core";
import { captureIo, errorJson, exitCodeFor, EXIT } from "../src/output.js";

describe("EXIT", () => {
  it("matches the PRD section 6 contract", () => {
    expect(EXIT).toEqual({
      ok: 0,
      not_found: 1,
      conflict: 2,
      invalid_title: 3,
      forbidden: 4,
      rate_limited: 5,
      usage: 6,
      lint_errors: 7,
      internal: 9,
    });
  });
});

describe("exitCodeFor", () => {
  it("maps every WikiError code to its exit code", () => {
    expect(exitCodeFor(notFound("x"))).toBe(1);
    expect(exitCodeFor(conflict("a", "b"))).toBe(2);
    expect(exitCodeFor(invalidTitle("r"))).toBe(3);
    expect(exitCodeFor(forbidden("f"))).toBe(4);
    expect(exitCodeFor(rateLimited())).toBe(5);
  });

  it("maps unknown errors to internal", () => {
    expect(exitCodeFor(new Error("boom"))).toBe(9);
    expect(exitCodeFor("string")).toBe(9);
  });
});

describe("errorJson", () => {
  it("includes details only when non-empty", () => {
    expect(errorJson(notFound("Home"))).toEqual({
      error: "not_found",
      message: expect.any(String),
      details: { path: "Home" },
    });
    expect(errorJson(forbidden("nope"))).toEqual({ error: "forbidden", message: "nope" });
  });

  it("wraps unknown errors as internal", () => {
    expect(errorJson(new Error("boom"))).toEqual({ error: "internal", message: "boom" });
  });
});

describe("captureIo", () => {
  it("captures stdout and stderr separately", () => {
    const { io, out, err } = captureIo();
    io.stdout("a");
    io.stderr("b");
    expect(out).toEqual(["a"]);
    expect(err).toEqual(["b"]);
  });
});
