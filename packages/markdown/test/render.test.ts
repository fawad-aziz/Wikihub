import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { renderMarkdown } from "../src/index.js";

const here = dirname(fileURLToPath(import.meta.url));
const goldenDir = join(here, "golden");

/** Collapses inter-tag whitespace and internal whitespace runs for stable comparison. */
function normalize(html: string): string {
  return html
    .replace(/>\s</g, "><")
    .replace(/[\t\n\r ]+/g, " ")
    .trim();
}

const goldenNames = readdirSync(goldenDir)
  .filter((f) => f.endsWith(".md"))
  .map((f) => f.replace(/\.md$/, ""));

for (const name of goldenNames) {
  it(`renders golden ${name}`, () => {
    const input = readFileSync(join(goldenDir, `${name}.md`), "utf8");
    const expected = readFileSync(join(goldenDir, `${name}.expected`), "utf8");
    const { html } = renderMarkdown(input);
    expect(normalize(html)).toBe(normalize(expected));
  });
}

describe("structural rendering", () => {
  it("renders GFM task lists with checkbox inputs", () => {
    const { html } = renderMarkdown("- [ ] one\n- [x] two\n");
    const n = normalize(html);
    expect(n).toContain('<input type="checkbox"');
    expect(n).toContain("checked");
    expect(n).toContain("one");
    expect(n).toContain("two");
  });
  it("renders fenced code with syntax highlighting", () => {
    const { html } = renderMarkdown("```js\nconst x = 1;\n```\n");
    const n = normalize(html);
    expect(n).toContain("<pre");
    expect(n).toContain("hljs");
    expect(n).toContain("language-js");
    expect(n).toContain("hljs-keyword");
  });
  it("keeps YAML front matter and does not render it", () => {
    const { html, frontmatter } = renderMarkdown(
      "---\ntitle: Home\nowner: platform\n---\n\n# Welcome\n",
    );
    expect(frontmatter).toEqual({ title: "Home", owner: "platform" });
    expect(html).not.toContain("title: Home");
    expect(normalize(html)).toContain('<h1 id="welcome">Welcome</h1>');
  });
  it("renders inline math as a placeholder span", () => {
    const { html } = renderMarkdown("Energy: $E = mc^2$ now.");
    expect(html).toContain("wikihub-math-inline");
    expect(html).toContain("E = mc^2");
  });
});
