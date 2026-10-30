// M15: the `wikihub search` command shares the core SearchIndex module.
import { afterAll, describe, expect, it } from "vitest";
import { cli, jsonOf, rmTree, seedWiki } from "./helpers.js";

const dirs: string[] = [];
afterAll(() => {
  for (const dir of dirs) rmTree(dir);
});

describe("wikihub search", () => {
  it("prints ranked results as JSON with title matches first", async () => {
    const repo = seedWiki();
    dirs.push(repo);
    const res = await cli(["search", "checklist", "--json"], repo);
    expect(res.code).toBe(0);
    const body = jsonOf(res) as {
      query: string;
      results: Array<{ path: string; title: string; titleMatch: boolean }>;
    };
    expect(body.query).toBe("checklist");
    expect(body.results[0]!.path).toBe("QA-Checklist");
    expect(body.results[0]!.title).toBe("QA Checklist");
    expect(body.results[0]!.titleMatch).toBe(true);
  });

  it("lists title and path in human output", async () => {
    const repo = seedWiki();
    dirs.push(repo);
    const res = await cli(["search", "pipeline"], repo);
    expect(res.code).toBe(0);
    expect(res.out.join("\n")).toContain("CI - Pipeline (CI-%2D-Pipeline)");
  });

  it("reports no results and exits ok for an unknown term", async () => {
    const repo = seedWiki();
    dirs.push(repo);
    const res = await cli(["search", "zebra"], repo);
    expect(res.code).toBe(0);
    expect(res.out.join("\n")).toContain("no results");
  });
});
