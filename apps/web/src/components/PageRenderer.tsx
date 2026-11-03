"use client";

import { useEffect, useRef } from "react";
import "katex/dist/katex.min.css";

// Module-scope dynamic imports keep the libraries code-split while starting
// the load as soon as the component module evaluates, so every consumer
// (re-renders, tests) shares one promise per library.
const mermaidModule = import("mermaid");
const katexModule = import("katex");

/**
 * Kit-only HTML adjustments applied to the server-produced page markup:
 * wide tables get a scroll wrapper, and the inline TOC blocks and mermaid
 * diagrams pick up their display classes (design/wikihub.css).
 */
function wrapForProse(html: string): string {
  return html
    .replace(/<table[\s\S]*?<\/table>/g, '<div class="table-wrap">$&</div>')
    .replace(/class="mermaid"/g, 'class="mermaid mermaid-block"')
    .replace(/class="wikihub-toc"/g, 'class="wikihub-toc toc-inline"')
    .replace(/class="wikihub-tosp"/g, 'class="wikihub-tosp toc-inline"');
}

/**
 * Renders server-produced page HTML and hydrates the two client-only
 * extensions: mermaid diagrams and KaTeX math (PRD M9). All other content is
 * static, sanitized HTML.
 */
export function PageRenderer({ html }: { html: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (root === null) return;
    const mermaidNodes = Array.from(root.querySelectorAll<HTMLElement>(".mermaid"));
    const mathNodes = Array.from(root.querySelectorAll<HTMLElement>(".wikihub-math"));
    if (mermaidNodes.length > 0) {
      mermaidModule
        .then((mod) => {
          const mermaid = mod.default;
          mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
          return mermaid.run({ nodes: mermaidNodes });
        })
        .catch(() => {
          // Leave the raw diagram text visible rather than a blank box.
        });
    }
    if (mathNodes.length > 0) {
      katexModule
        .then((mod) => {
          const katex = mod.default;
          for (const el of mathNodes) {
            katex.render(el.textContent ?? "", el, {
              displayMode: el.classList.contains("wikihub-math-block"),
              throwOnError: false,
            });
          }
        })
        .catch(() => {
          // Leave the raw LaTeX visible rather than a blank box.
        });
    }
  }, [html]);

  return (
    <div className="prose" ref={ref} dangerouslySetInnerHTML={{ __html: wrapForProse(html) }} />
  );
}
