import { buildTree, type PageNode } from "@wikihub/core";
import { describe, expect, it } from "vitest";
import { decodeUrlSegment, firstPage, pageHref, suggestTitles, walkPath } from "../src/lib/page";

const root: PageNode[] = buildTree(
  [
    "Home.md",
    "Setup-Guide.md",
    "Setup-Guide/Windows.md",
    "CI-%2D-Pipeline.md",
    "Team-Handbook/Vacation%3A-Policy.md",
  ],
  { "": "Home\nSetup-Guide\nCI-%2D-Pipeline\nTeam-Handbook\n" },
);

describe("walkPath", () => {
  it("resolves decoded title segments", () => {
    const node = walkPath(["Setup Guide", "Windows"], root, {});
    expect(node?.path).toBe("Setup-Guide/Windows");
  });

  it("resolves encoded path segments", () => {
    const node = walkPath(["Setup-Guide", "Windows"], root, {});
    expect(node?.path).toBe("Setup-Guide/Windows");
  });

  it("resolves pageId segments via the redirects table", () => {
    const node = walkPath(["12345"], root, { "12345": "/wiki/Home" });
    expect(node?.path).toBe("Home");
  });

  it("resolves percent-encoded segments as the Next.js 14 App Router delivers them", () => {
    expect(walkPath(["Setup%20Guide", "Windows"], root, {})?.path).toBe("Setup-Guide/Windows");
    expect(walkPath(["CI%20-%20Pipeline"], root, {})?.path).toBe("CI-%2D-Pipeline");
    expect(walkPath(["Team%20Handbook", "Vacation%3A%20Policy"], root, {})?.path).toBe(
      "Team-Handbook/Vacation%3A-Policy",
    );
  });

  it("keeps a bare percent sign when decoding fails", () => {
    expect(decodeUrlSegment("100%")).toBe("100%");
    expect(decodeUrlSegment("Setup%20Guide")).toBe("Setup Guide");
  });

  it("returns null for unknown segments", () => {
    expect(walkPath(["Nope"], root, {})).toBeNull();
    expect(walkPath(["Setup Guide", "Nope"], root, {})).toBeNull();
  });
});

describe("pageHref", () => {
  it("encodes titles per segment", () => {
    expect(pageHref("Home")).toBe("/wiki/Home");
    expect(pageHref("CI-%2D-Pipeline")).toBe("/wiki/CI%20-%20Pipeline");
    expect(pageHref("Team-Handbook/Vacation%3A-Policy")).toBe(
      "/wiki/Team%20Handbook/Vacation%3A%20Policy",
    );
  });
});

describe("suggestTitles", () => {
  it("returns nothing for an empty query", () => {
    expect(suggestTitles("", root)).toEqual([]);
  });

  it("ranks prefix matches", () => {
    expect(suggestTitles("set", root, 5).map((s) => s.path)).toEqual(["Setup-Guide"]);
  });

  it("is case-insensitive and finds partial matches", () => {
    expect(suggestTitles("POLICY", root, 5).map((s) => s.path)).toEqual([
      "Team-Handbook/Vacation%3A-Policy",
    ]);
  });
});

describe("firstPage", () => {
  it("returns the first ordered root page", () => {
    expect(firstPage(root)?.path).toBe("Home");
  });
});
