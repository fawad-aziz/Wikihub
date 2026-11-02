import { describe, expect, it } from "vitest";
import { lintWiki, type LintInput } from "../src/index.js";

function input(pages: Record<string, string>, orders: Record<string, string[]>): LintInput {
  return { pages, orders, attachments: [], redirects: {} };
}

const page = (fm: string) => `${fm}---\n\n# Page\n\nBody.\n`;

describe("lintWiki bad-front-matter", () => {
  it("warns (never errors) on a malformed depends_on", () => {
    const report = lintWiki(input({ Page: page("---\ndepends_on: 42\n") }, { "": ["Page"] }));
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(1);
    expect(report.issues).toEqual([
      {
        rule: "bad-front-matter",
        severity: "warning",
        path: "Page",
        message: 'Front matter field "depends_on" must be a string or a list of strings',
        detail: "depends_on",
      },
    ]);
  });

  it("warns on unknown front matter fields", () => {
    const report = lintWiki(input({ Page: page("---\nflorp: x\n") }, { "": ["Page"] }));
    expect(report.warnings).toBe(1);
    expect(report.issues[0]!.rule).toBe("bad-front-matter");
    expect(report.issues[0]!.detail).toBe("florp");
  });

  it("warns on front matter that is not valid YAML", () => {
    const report = lintWiki(input({ Page: page("---\na: [unclosed\n") }, { "": ["Page"] }));
    expect(report.errors).toBe(0);
    expect(report.warnings).toBe(1);
    expect(report.issues[0]!.message).toBe("Front matter is not valid YAML");
  });

  it("warns on front matter that is not a key/value mapping", () => {
    const report = lintWiki(input({ Page: page("---\n- a\n- b\n") }, { "": ["Page"] }));
    expect(report.warnings).toBe(1);
    expect(report.issues[0]!.message).toBe("Front matter must be a key/value mapping");
  });

  it("stays silent on the fixture-style title and owner fields", () => {
    const report = lintWiki(
      input({ Home: page("---\ntitle: Home\nowner: platform\n") }, { "": ["Home"] }),
    );
    expect(report.issues).toEqual([]);
  });

  it("accepts a full valid template front matter", () => {
    const fm =
      "---\ntemplate: feature\ncomponent: Orders\napis: GetOrders\ndepends_on: [One, Two]\nversion: 1.0.0\nowner: me\n";
    const report = lintWiki(input({ Page: page(fm) }, { "": ["Page"] }));
    expect(report.issues).toEqual([]);
  });

  it("ignores pages without front matter and horizontal rules in the body", () => {
    const report = lintWiki(
      input({ Page: "# Page\n\n---\n\nA rule, not front matter.\n" }, { "": ["Page"] }),
    );
    expect(report.issues).toEqual([]);
  });

  it("reports multiple issues on one page in deterministic order", () => {
    const fm = "---\nzeta: 1\nowner: 9\nalpha: 2\n";
    const report = lintWiki(input({ Page: page(fm) }, { "": ["Page"] }));
    const issues = report.issues;
    expect(issues).toHaveLength(3);
    expect(issues.map((i) => i.detail)).toEqual(["owner", "alpha", "zeta"]);
    expect(issues.every((i) => i.severity === "warning")).toBe(true);
  });
});
