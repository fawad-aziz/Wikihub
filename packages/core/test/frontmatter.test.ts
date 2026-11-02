import { describe, expect, it } from "vitest";
import {
  extractFrontMatter,
  parseFrontMatter,
  replaceFrontMatter,
  serializeFrontMatter,
  validateFrontMatter,
} from "../src/index.js";

describe("extractFrontMatter", () => {
  it("returns null raw and the whole body for a page without front matter", () => {
    const source = "# Home\n\nBody text.";
    expect(extractFrontMatter(source)).toEqual({ raw: null, body: source });
  });

  it("splits the block and keeps the body byte-identical", () => {
    const source = "---\ntitle: Home\nowner: platform\n---\n\n# Home\n\nBody.";
    const { raw, body } = extractFrontMatter(source);
    expect(raw).toBe("title: Home\nowner: platform\n");
    expect(body).toBe("\n# Home\n\nBody.");
  });

  it("handles CRLF line endings", () => {
    const source = "---\r\ntitle: Home\r\n---\r\n\r\n# Home";
    const { raw, body } = extractFrontMatter(source);
    expect(raw).not.toBeNull();
    expect(parseFrontMatter(raw!)).toEqual({ title: "Home" });
    expect(body).toBe("\r\n# Home");
  });

  it("treats an unclosed opening delimiter as body", () => {
    const source = "---\nnot front matter\nstill body";
    expect(extractFrontMatter(source)).toEqual({ raw: null, body: source });
  });

  it("only the first line can open the block", () => {
    const source = "text\n---\ntitle: x\n---\n";
    expect(extractFrontMatter(source).raw).toBe(null);
  });
});

describe("parseFrontMatter", () => {
  it("parses a YAML mapping", () => {
    expect(parseFrontMatter("apis:\n  - GetOrders\n  - PutOrders\ncomponent: Orders\n")).toEqual({
      apis: ["GetOrders", "PutOrders"],
      component: "Orders",
    });
  });

  it("returns null for empty or non-mapping YAML", () => {
    expect(parseFrontMatter("")).toBe(null);
    expect(parseFrontMatter("- a\n- b\n")).toBe(null);
    expect(parseFrontMatter("just a string\n")).toBe(null);
  });

  it("returns null for invalid YAML", () => {
    expect(parseFrontMatter("a: [unclosed\n")).toBe(null);
  });
});

describe("serializeFrontMatter", () => {
  it("emits a closed block ending in a newline", () => {
    expect(serializeFrontMatter({ owner: "me" })).toBe("---\nowner: me\n---\n");
  });

  it("emits nothing for null or an empty object", () => {
    expect(serializeFrontMatter(null)).toBe("");
    expect(serializeFrontMatter({})).toBe("");
  });
});

describe("replaceFrontMatter", () => {
  it("replaces fields and keeps the body byte-identical", () => {
    const source = "---\ntitle: Home\nowner: old\n---\n\n# Home\n\nBody with  double  spaces.";
    const out = replaceFrontMatter(source, { title: "Home", owner: "new" });
    expect(out).toBe("---\ntitle: Home\nowner: new\n---\n\n# Home\n\nBody with  double  spaces.");
  });

  it("adds a block to a page without front matter", () => {
    const source = "# X\n\nbody";
    expect(replaceFrontMatter(source, { owner: "me" })).toBe("---\nowner: me\n---\n# X\n\nbody");
  });

  it("strips the block when passed null", () => {
    const source = "---\nowner: me\n---\n\nbody";
    expect(replaceFrontMatter(source, null)).toBe("\nbody");
  });

  it("round-trips: re-extracting gives the same fm and body", () => {
    const source = "---\na: 1\n---\nbody";
    const out = replaceFrontMatter(source, { b: "two", a: 1 });
    const { raw, body } = extractFrontMatter(out);
    expect(body).toBe("body");
    expect(parseFrontMatter(raw!)).toEqual({ b: "two", a: 1 });
  });
});

describe("validateFrontMatter", () => {
  it("accepts absent front matter and empty (null) values", () => {
    expect(validateFrontMatter(null)).toEqual([]);
    expect(validateFrontMatter({})).toEqual([]);
    expect(validateFrontMatter({ component: null, apis: null, depends_on: null })).toEqual([]);
  });

  it("accepts every known field with a valid value", () => {
    expect(
      validateFrontMatter({
        title: "T",
        template: "feature",
        component: "C",
        apis: "GetOrders",
        depends_on: ["A", "B"],
        version: "1.2.0",
        owner: "me",
      }),
    ).toEqual([]);
  });

  it("accepts apis and depends_on as a string or a list of strings", () => {
    expect(validateFrontMatter({ apis: ["a", "b"], depends_on: "one" })).toEqual([]);
  });

  it("warns on a malformed depends_on (PRD M24 done-when)", () => {
    expect(validateFrontMatter({ depends_on: 42 })).toEqual([
      {
        field: "depends_on",
        reason: "bad_type",
        message: 'Front matter field "depends_on" must be a string or a list of strings',
      },
    ]);
  });

  it("warns on a depends_on list with a non-string entry", () => {
    expect(validateFrontMatter({ depends_on: ["ok", 7] })).toEqual([
      {
        field: "depends_on",
        reason: "bad_type",
        message: 'Front matter field "depends_on" must be a string or a list of strings',
      },
    ]);
  });

  it("warns on scalar fields with the wrong type", () => {
    expect(validateFrontMatter({ component: 5, version: ["1"] })).toEqual([
      {
        field: "component",
        reason: "bad_type",
        message: 'Front matter field "component" must be a string',
      },
      {
        field: "version",
        reason: "bad_type",
        message: 'Front matter field "version" must be a string',
      },
    ]);
  });

  it("warns on unknown fields", () => {
    expect(validateFrontMatter({ florp: "x", zebra: "y" })).toEqual([
      {
        field: "florp",
        reason: "unknown_field",
        message: 'Unknown front matter field "florp"',
      },
      {
        field: "zebra",
        reason: "unknown_field",
        message: 'Unknown front matter field "zebra"',
      },
    ]);
  });

  it("orders issues deterministically: known fields first, then unknown", () => {
    const issues = validateFrontMatter({ owner: 1, zeta: 2, apis: 3, alpha: 4 });
    expect(issues.map((i) => i.field)).toEqual(["apis", "owner", "alpha", "zeta"]);
  });
});
