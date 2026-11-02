import { describe, it, expect } from "vitest";
import { extractEntities, buildLinkGraph } from "../src/index.js";
import { readFixture } from "./fixtures.js";

const PAGES = [
  { path: "Orders-API.md", markdown: readFixture("Orders-API.md") },
  { path: "Deployment.md", markdown: readFixture("Deployment.md") },
  { path: "Troubleshooting.md", markdown: readFixture("Troubleshooting.md") },
];

describe("determinism", () => {
  it("extraction produces identical results across runs", () => {
    const first = PAGES.map((p) => extractEntities(p.markdown, p.path));
    const second = PAGES.map((p) => extractEntities(p.markdown, p.path));
    expect(second).toEqual(first);
  });

  it("link graph produces identical results across runs with shuffled input order", () => {
    const a = buildLinkGraph(PAGES);
    const b = buildLinkGraph([...PAGES].reverse());
    expect(b).toEqual(a);
  });
});

describe("performance", () => {
  function generatedPages(count: number) {
    const pages: Array<{ path: string; markdown: string }> = [];
    for (let i = 0; i < count; i++) {
      const name = `Page-${i}`;
      const markdown = [
        `---`,
        `title: ${name}`,
        `apis: /v1/items`,
        `---`,
        `# ${name}`,
        ``,
        `The \`GET /v1/items/{id}\` call returns \`items.batch.size\` rows.`,
        ``,
        `## Errors`,
        ``,
        `\`ERR_NOT_FOUND\` when the item is missing.`,
        ``,
        `See [next](Page-${(i + 1) % count}.md) for more.`,
        ``,
      ].join("\n");
      pages.push({ path: `${name}.md`, markdown });
    }
    return pages;
  }

  it("extracts entities and builds the graph for 1,000 pages in under 5 seconds", () => {
    const pages = generatedPages(1000);
    const start = Date.now();
    for (const page of pages) extractEntities(page.markdown, page.path);
    buildLinkGraph(pages);
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(5000);
  });
});
