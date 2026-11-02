import { describe, it, expect } from "vitest";
import { chunkByHeading } from "../src/chunk.js";
import { readFixture } from "./fixtures.js";

describe("chunkByHeading", () => {
  it("chunks Orders-API.md by ATX headings with slugs and line ranges", () => {
    const chunks = chunkByHeading(readFixture("Orders-API.md"));
    // Front matter is stripped before chunking, so line 1 is the H1.
    expect(chunks.map((c) => c.id)).toEqual(["orders-api", "errors", "configuration"]);
    expect(chunks[0]!.heading).toBe("Orders API");
    expect(chunks[0]!.startLine).toBe(1);
    expect(chunks[0]!.endLine).toBe(5);
    expect(chunks[1]!.startLine).toBe(6);
    expect(chunks[1]!.endLine).toBe(10);
    expect(chunks[2]!.startLine).toBe(11);
    expect(chunks[2]!.endLine).toBe(14);
    expect(chunks[1]!.text.split("\n")[0]).toBe("## Errors");
  });

  it("emits a top chunk (id empty) for content before the first heading", () => {
    const chunks = chunkByHeading("Intro line\n\n## Section\nbody\n");
    expect(chunks.map((c) => c.id)).toEqual(["", "section"]);
    expect(chunks[0]!.startLine).toBe(1);
    expect(chunks[0]!.endLine).toBe(2);
    expect(chunks[0]!.text).toBe("Intro line\n");
    expect(chunks[1]!.startLine).toBe(3);
    expect(chunks[1]!.endLine).toBe(4);
  });

  it("uses the whole body as the top chunk when there are no headings", () => {
    const chunks = chunkByHeading("only text\nmore text\n");
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.id).toBe("");
    expect(chunks[0]!.startLine).toBe(1);
    expect(chunks[0]!.endLine).toBe(2);
  });

  it("ignores heading-like lines inside code fences", () => {
    const chunks = chunkByHeading(readFixture("Deployment.md"));
    expect(chunks.map((c) => c.id)).toEqual(["deployment", "rollout", "notes"]);
    const notes = chunks[2]!;
    expect(notes.text).toContain("# this line is inside a fence, not a heading");
    expect(notes.endLine).toBe(13);
  });

  it("suffixes duplicate slugs with -2 and -3", () => {
    const chunks = chunkByHeading("## A\nx\n## A\ny\n## A\nz\n## A\nw\n");
    expect(chunks.map((c) => c.id)).toEqual(["a", "a-2", "a-3", "a-4"]);
  });

  it("returns no chunks for an empty body", () => {
    expect(chunkByHeading("")).toEqual([]);
  });
});
