// M15: the pure search index (FR-11) - titles, content, highlighted snippets,
// and the outbound link index that M17 reuses for backlinks.
import { describe, expect, it } from "vitest";
import { buildSearchIndex } from "../src/search.js";

const wiki = [
  { path: "Alpha", title: "Alpha", content: "beta beta body" },
  { path: "Beta-Notes", title: "Beta Notes", content: "alpha once, alpha twice" },
  { path: "Gamma", title: "Gamma", content: "unrelated" },
];

describe("buildSearchIndex.search", () => {
  it("ranks title matches above body matches", () => {
    const results = buildSearchIndex(wiki).search("alpha");
    expect(results.map((r) => r.path)).toEqual(["Alpha", "Beta-Notes"]);
    expect(results[0]!.titleMatch).toBe(true);
    expect(results[1]!.titleMatch).toBe(false);
  });

  it("requires every query token (AND semantics)", () => {
    expect(buildSearchIndex(wiki).search("alpha gamma")).toEqual([]);
    // Both pages carry the two tokens across title and body; the tie
    // breaks by path.
    expect(
      buildSearchIndex(wiki)
        .search("alpha beta")
        .map((r) => r.path),
    ).toEqual(["Alpha", "Beta-Notes"]);
  });

  it("is case-insensitive and returns nothing for an empty query", () => {
    const index = buildSearchIndex(wiki);
    expect(index.search("ALPHA").map((r) => r.path)).toEqual(["Alpha", "Beta-Notes"]);
    expect(index.search("   ")).toEqual([]);
    expect(index.search("nope")).toEqual([]);
  });

  it("highlights matched terms in the snippet and escapes HTML", () => {
    const index = buildSearchIndex([
      { path: "P", title: "P", content: "before <script>alert(1)</script> alpha after" },
    ]);
    const [result] = index.search("alpha");
    expect(result!.snippet).toContain("<mark>alpha</mark>");
    expect(result!.snippet).toContain("&lt;script&gt;");
    expect(result!.snippet).not.toContain("<script>");
  });

  it("highlights the title when only the title matches", () => {
    const index = buildSearchIndex([
      { path: "Solo", title: "Solo Match", content: "nothing relevant" },
    ]);
    const [result] = index.search("solo");
    expect(result!.titleMatch).toBe(true);
    expect(result!.snippet).toBe("<mark>Solo</mark> Match");
  });

  it("breaks ties deterministically by path and caps results at the limit", () => {
    const tied = buildSearchIndex([
      { path: "Zed", title: "Zed", content: "same" },
      { path: "Amy", title: "Amy", content: "same" },
    ]);
    expect(tied.search("same").map((r) => r.path)).toEqual(["Amy", "Zed"]);
    const many = buildSearchIndex(
      ["a", "b", "c"].map((p) => ({ path: p, title: p, content: "x" })),
    );
    expect(many.search("x", 2)).toHaveLength(2);
  });
});

describe("buildSearchIndex.linkIndex", () => {
  it("maps each page to its outbound page links", () => {
    const index = buildSearchIndex([
      {
        path: "Home",
        title: "Home",
        content:
          "See [Setup](/wiki/Setup-Guide) and [Linux](Setup-Guide/Linux.md), " +
          "skip [ext](https://x.io) and [att](/.attachments/a.png).",
      },
      { path: "Setup-Guide", title: "Setup Guide", content: "Back to [Home](../Home.md)." },
      { path: "Setup-Guide/Linux", title: "Linux", content: "no links" },
    ]);
    expect(index.linkIndex()).toEqual({
      Home: ["Setup-Guide", "Setup-Guide/Linux"],
      "Setup-Guide": ["Home"],
      "Setup-Guide/Linux": [],
    });
  });
});
