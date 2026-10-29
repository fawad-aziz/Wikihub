import { describe, it, expect } from "vitest";
import { renderMarkdown } from "../src/index.js";

describe("M6 ADO extensions", () => {
  it("renders [[_TOC_]] (Architecture Overview fixture)", () => {
    const { html } = renderMarkdown("# Architecture Overview\n\n[[_TOC_]]\n");
    expect(html).toContain('<div class="wikihub-toc" id="wikihub-toc"></div>');
  });
  it("renders [[_TOSP_]] using a resolver (Setup Guide fixture)", () => {
    const { html } = renderMarkdown("[[_TOSP_]]", {
      tosp: () => [
        { title: "Windows", path: "Setup-Guide/Windows" },
        { title: "Linux", path: "Setup-Guide/Linux" },
      ],
    });
    expect(html).toContain("wikihub-tosp");
    expect(html).toContain('<a href="/wiki/Setup-Guide/Windows">Windows</a>');
    expect(html).toContain('<a href="/wiki/Setup-Guide/Linux">Linux</a>');
  });
  it("renders a ```mermaid fence (CI - Pipeline fixture)", () => {
    const { html } = renderMarkdown("```mermaid\ngraph LR\n  A[PR] --> B[pnpm verify]\n```\n");
    expect(html).toContain('class="mermaid"');
    expect(html).toContain("graph LR");
    expect(html).toContain("A[PR]");
  });
  it("renders a ::: mermaid block (Architecture Overview fixture)", () => {
    const { html } = renderMarkdown("::: mermaid\ngraph TB\n  W[Web app] --> C[core]\n:::\n");
    expect(html).toContain('class="mermaid"');
    expect(html).toContain("graph TB");
  });
  it("applies image sizing (Setup Guide fixture)", () => {
    const { html } = renderMarkdown("![Setup flow](/.attachments/flow.png =480)\n");
    expect(html).toContain('width="480"');
    expect(html).not.toContain("wikihub-size");
  });
  it("leaves extensions inside code fences alone", () => {
    const { html } = renderMarkdown("```\n[[_TOC_]]\n::: mermaid\n```\n");
    expect(html).toContain("[[_TOC_]]");
    expect(html).toContain("::: mermaid");
    expect(html).not.toContain("wikihub-toc");
  });
  it("passes unknown ::: syntax through unchanged", () => {
    const { html } = renderMarkdown("::: danger\nWatch out\n:::\n");
    expect(html).toContain("Watch out");
    expect(html).not.toContain('class="mermaid"');
  });

  it("runs extra hast plugins after the built-in pipeline (link rewriting)", () => {
    const rewrite = (root: unknown): void => {
      const walk = (node: unknown): void => {
        if (typeof node !== "object" || node === null) return;
        const el = node as {
          type?: unknown;
          tagName?: unknown;
          properties?: Record<string, unknown>;
          children?: unknown[];
        };
        if (
          el.type === "element" &&
          el.tagName === "a" &&
          typeof el.properties?.href === "string"
        ) {
          el.properties.href = `/wiki/${el.properties.href}`;
        }
        for (const child of el.children ?? []) walk(child);
      };
      walk(root);
    };
    const { html } = renderMarkdown("[home](Home.md)", { plugins: [rewrite] });
    expect(html).toContain('href="/wiki/Home.md"');
  });
});
