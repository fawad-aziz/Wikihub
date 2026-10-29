import { describe, it, expect } from "vitest";
import {
  classifyHref,
  extractLinks,
  resolveWikiTarget,
  joinPaths,
  relativePath,
  rewriteLinks,
  type LinkKind,
} from "../src/index.js";

describe("classifyHref", () => {
  const cases: Array<[string, LinkKind]> = [
    ["CI-%2D-Pipeline.md", "relative"],
    ["../Setup-Guide.md", "relative"],
    ["/wiki/Setup-Guide", "wiki-absolute"],
    ["/some/other.md", "wiki-absolute"],
    ["/.attachments/flow.png", "attachment"],
    ["/wiki?pageId=12345", "pageId"],
    ["https://example.com/page?wiki=1", "external"],
    ["mailto:a@b.c", "external"],
    ["#section", "anchor"],
  ];
  for (const [href, kind] of cases) {
    it(`classifies ${href} as ${kind}`, () => {
      expect(classifyHref(href)).toBe(kind);
    });
  }
});

describe("extractLinks", () => {
  it("extracts links with kind, line number, and image flag", () => {
    const md =
      "see [pipe](CI-%2D-Pipeline.md)\nand [abs](/wiki/Home) and [img](/.attachments/flow.png)\n";
    const links = extractLinks(md);
    expect(links).toEqual([
      { href: "CI-%2D-Pipeline.md", kind: "relative", line: 1, isImage: false, text: "pipe" },
      { href: "/wiki/Home", kind: "wiki-absolute", line: 2, isImage: false, text: "abs" },
      { href: "/.attachments/flow.png", kind: "attachment", line: 2, isImage: false, text: "img" },
    ]);
  });
  it("ignores links inside fenced code blocks", () => {
    const md = "```\n[hidden](CI-%2D-Pipeline.md)\n```\n[shown](CI-%2D-Pipeline.md)";
    expect(extractLinks(md)).toHaveLength(1);
    expect(extractLinks(md)[0]!.line).toBe(4);
  });
  it("ignores links inside inline code spans", () => {
    const md = "use `[bad](CI-%2D-Pipeline.md)` here [ok](CI-%2D-Pipeline.md)";
    expect(extractLinks(md)).toHaveLength(1);
    expect(extractLinks(md)[0]!.text).toBe("ok");
  });
  it("keeps a ~~~ fence open across a ``` line", () => {
    const md = "~~~\n[a](x.md)\n```\n[b](y.md)\n~~~";
    expect(extractLinks(md)).toHaveLength(0);
  });
  it("extracts autolinks and classifies pageId autolinks", () => {
    const md =
      "legacy: <https://dev.azure.com/a/b/_wiki/wikis/W.wiki?pageId=7> and <https://example.com>\n";
    const links = extractLinks(md);
    expect(links).toEqual([
      {
        href: "https://dev.azure.com/a/b/_wiki/wikis/W.wiki?pageId=7",
        kind: "pageId",
        line: 1,
        isImage: false,
        text: "https://dev.azure.com/a/b/_wiki/wikis/W.wiki?pageId=7",
      },
      {
        href: "https://example.com",
        kind: "external",
        line: 1,
        isImage: false,
        text: "https://example.com",
      },
    ]);
  });
  it("does not double count bracketed autolinks", () => {
    const md = "[x](<https://a.com>)";
    expect(extractLinks(md)).toEqual([
      { href: "https://a.com", kind: "external", line: 1, isImage: false, text: "x" },
    ]);
  });
});

describe("resolveWikiTarget", () => {
  it("resolves wiki-absolute and relative links", () => {
    expect(resolveWikiTarget("/wiki/Setup-Guide")).toBe("Setup-Guide");
    expect(resolveWikiTarget("CI-%2D-Pipeline.md")).toBe("CI-%2D-Pipeline");
    expect(resolveWikiTarget("../Setup-Guide.md", "Team-Handbook")).toBe("Setup-Guide");
  });
  it("returns null for non-page links", () => {
    expect(resolveWikiTarget("/.attachments/flow.png")).toBeNull();
    expect(resolveWikiTarget("https://x", "")).toBeNull();
    expect(resolveWikiTarget("#anchor")).toBeNull();
  });
});

describe("joinPaths / relativePath", () => {
  it("joinPaths pops .. leniently", () => {
    expect(joinPaths("Team-Handbook", "../Setup-Guide.md")).toBe("Setup-Guide.md");
    expect(joinPaths("", "CI.md")).toBe("CI.md");
  });
  it("relativePath adds .. to climb out of a directory", () => {
    expect(relativePath("", "Setup-Guide/Windows.md")).toBe("Setup-Guide/Windows.md");
    expect(relativePath("Team-Handbook", "QA-Checklist.md")).toBe("../QA-Checklist.md");
    expect(relativePath("Setup-Guide", "Setup-Guide.md")).toBe("../Setup-Guide.md");
  });
});

describe("rewriteLinks", () => {
  it("a rewrite followed by the inverse returns the original text", () => {
    const original =
      "See [the pipeline](CI-%2D-Pipeline.md) and [also](/wiki/CI-%2D-Pipeline) for details.";
    const once = rewriteLinks(original, "CI-%2D-Pipeline", "Team-Handbook/CI-%2D-Pipeline", "");
    const back = rewriteLinks(once, "Team-Handbook/CI-%2D-Pipeline", "CI-%2D-Pipeline", "");
    expect(back).toBe(original);
  });
  it("rewrites links that change folder depth (subtree move)", () => {
    const original = "Go to [Windows](Setup-Guide/Windows.md) page.";
    expect(rewriteLinks(original, "Setup-Guide", "Guides", "")).toBe(
      "Go to [Windows](Guides/Windows.md) page.",
    );
  });
  it("leaves links inside code fences unchanged", () => {
    const md = "```\n[x](CI-%2D-Pipeline.md)\n```\n[y](CI-%2D-Pipeline.md)";
    const out = rewriteLinks(md, "CI-%2D-Pipeline", "Other", "");
    expect(out).toContain("[x](CI-%2D-Pipeline.md)");
    expect(out).toContain("[y](Other.md)");
  });
  it("preserves #anchor and .md presence", () => {
    const out = rewriteLinks("[a](CI-%2D-Pipeline.md#step)", "CI-%2D-Pipeline", "New", "");
    expect(out).toBe("[a](New.md#step)");
  });
  it("climbs out of the renamed page's own folder for a parent link", () => {
    const withMd = rewriteLinks(
      "Back to [Setup Guide](../Setup-Guide.md)",
      "Setup-Guide",
      "Getting-Started",
      "Getting-Started",
    );
    expect(withMd).toBe("Back to [Setup Guide](../Getting-Started.md)");
    const bare = rewriteLinks(
      "Back to [Setup Guide](../Setup-Guide)",
      "Setup-Guide",
      "Getting-Started",
      "Getting-Started",
    );
    expect(bare).toBe("Back to [Setup Guide](../Getting-Started)");
  });
});
