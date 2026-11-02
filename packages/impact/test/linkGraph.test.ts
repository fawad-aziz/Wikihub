import { describe, it, expect } from "vitest";
import { buildLinkGraph } from "../src/index.js";
import { readFixture } from "./fixtures.js";

const PAGES = [
  { path: "Orders-API.md", markdown: readFixture("Orders-API.md") },
  { path: "Deployment.md", markdown: readFixture("Deployment.md") },
  { path: "Troubleshooting.md", markdown: readFixture("Troubleshooting.md") },
];

describe("buildLinkGraph", () => {
  const graph = buildLinkGraph(PAGES);

  it("computes outgoing links for Troubleshooting.md (sorted)", () => {
    expect(graph.outgoing["Troubleshooting.md"]).toEqual(["Deployment.md", "Orders-API.md"]);
    expect(graph.outgoing["Orders-API.md"]).toEqual([]);
    expect(graph.outgoing["Deployment.md"]).toEqual([]);
  });

  it("computes incoming links", () => {
    expect(graph.incoming["Orders-API.md"]).toEqual(["Troubleshooting.md"]);
    expect(graph.incoming["Deployment.md"]).toEqual(["Troubleshooting.md"]);
    expect(graph.incoming["Troubleshooting.md"]).toEqual([]);
  });

  it("includes every page as a key, even without links", () => {
    expect(Object.keys(graph.outgoing).sort()).toEqual([
      "Deployment.md",
      "Orders-API.md",
      "Troubleshooting.md",
    ]);
    expect(Object.keys(graph.incoming).sort()).toEqual([
      "Deployment.md",
      "Orders-API.md",
      "Troubleshooting.md",
    ]);
  });

  it("drops self links, missing targets and attachments", () => {
    const graph = buildLinkGraph([
      { path: "A.md", markdown: "[self](A.md) [missing](Nope.md) [att](/.attachments/x.png)\n" },
      { path: "B.md", markdown: "" },
    ]);
    expect(graph.outgoing["A.md"]).toEqual([]);
    expect(graph.outgoing["B.md"]).toEqual([]);
  });

  it("resolves wiki-absolute links and relative links with ../", () => {
    const graph = buildLinkGraph([
      {
        path: "docs/A.md",
        markdown: "[to B](/wiki/docs/B.md) [sibling](./B.md) [up](../Top.md)\n",
      },
      { path: "docs/B.md", markdown: "" },
      { path: "Top.md", markdown: "" },
    ]);
    expect(graph.outgoing["docs/A.md"]).toEqual(["Top.md", "docs/B.md"]);
  });

  it("resolves extensionless targets by appending .md", () => {
    const graph = buildLinkGraph([
      { path: "A.md", markdown: "[b](B)\n" },
      { path: "B.md", markdown: "" },
    ]);
    expect(graph.outgoing["A.md"]).toEqual(["B.md"]);
  });

  it("ignores links inside code fences and inline code", () => {
    const graph = buildLinkGraph([
      { path: "A.md", markdown: "```\n[fenced](B.md)\n```\n`[inline](B.md)`\n" },
      { path: "B.md", markdown: "" },
    ]);
    expect(graph.outgoing["A.md"]).toEqual([]);
  });
});
