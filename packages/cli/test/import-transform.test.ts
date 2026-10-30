// M19: the pure transform step of `wikihub import ado` (PRD section 7,
// step 3): pageId links become relative wiki links, #1234 work item
// references become full ADO links, and @<GUID> mentions become names.
import { describe, expect, it } from "vitest";
import { transformPage } from "../src/ops/importTransform.js";

const GUID = "8f3c1a2b-4d5e-6f70-8192-a3b4c5d6e7f8";
const OTHER_GUID = "9a2f0c4e-1b3d-4e5f-8a9b-0c1d2e3f4a5b";
const WORKITEM_BASE = "https://dev.azure.com/org/proj";

describe("transformPage: pageId links", () => {
  it("rewrites mapped pageId links to relative wiki paths, keeping anchors", () => {
    const md =
      "[a](/wiki/x?pageId=101) [b](https://dev.azure.com/o/p/_wiki/wikis/w.wiki?pageId=102#frag)\n";
    const { markdown, issues } = transformPage(md, "Dir/Sub", {
      redirects: { "101": "Target/Page", "102": "Top" },
    });
    expect(markdown).toBe("[a](../../Target/Page) [b](../../Top#frag)\n");
    expect(issues).toEqual([]);
  });

  it("leaves unmapped pageId links untouched and records an issue", () => {
    const md = "[x](/wiki/legacy?pageId=777)\n";
    const { markdown, issues } = transformPage(md, "", { redirects: {} });
    expect(markdown).toBe(md);
    expect(issues).toEqual([{ kind: "pageId", ref: "777" }]);
  });

  it("ignores pageId links inside code fences", () => {
    const md = "```\n[x](/wiki/?pageId=101)\n```\n";
    const { markdown, issues } = transformPage(md, "", { redirects: { "101": "Home" } });
    expect(markdown).toBe(md);
    expect(issues).toEqual([]);
  });
});

describe("transformPage: work item references", () => {
  it("rewrites #1234 references to full ADO work item links", () => {
    const md = "See #1234 for details and #5 too.\n";
    const { markdown, issues } = transformPage(md, "", { workItemBase: WORKITEM_BASE });
    const expected = `See [#1234](${WORKITEM_BASE}/_workitems/edit/1234) for details and #5 too.\n`;
    expect(markdown).toBe(expected);
    expect(issues).toEqual([]);
  });

  it("skips code fences, inline code and url#anchor references", () => {
    const md =
      "```\n#9999 in a fence\n```\n\nInline `#8888` code and [anchor](https://x.com/a#1234) stay.\n";
    const { markdown, issues } = transformPage(md, "", { workItemBase: WORKITEM_BASE });
    expect(markdown).toBe(md);
    expect(issues).toEqual([]);
  });

  it("does nothing without a work item base", () => {
    const { markdown, issues } = transformPage("See #1234.\n", "");
    expect(markdown).toBe("See #1234.\n");
    expect(issues).toEqual([]);
  });
});

describe("transformPage: mentions", () => {
  it("resolves mapped GUIDs to names and reports unmapped ones", () => {
    const md = `Hi @{${GUID}} and @<${OTHER_GUID}>.\n`;
    const { markdown, issues } = transformPage(md, "", { users: { [GUID]: "Jane Doe" } });
    expect(markdown).toBe("Hi @Jane Doe and @<9a2f0c4e-1b3d-4e5f-8a9b-0c1d2e3f4a5b>.\n");
    expect(issues).toEqual([{ kind: "mention", ref: OTHER_GUID }]);
  });
});
