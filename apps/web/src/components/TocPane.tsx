import type { Heading } from "@wikihub/markdown";

/**
 * The on-page table of contents rail (FR-21): heading anchors from the render
 * result, hiding itself when the page has no sub-headings (depth >= 2).
 */
export function TocPane({ headings }: { headings: Heading[] }) {
  const items = headings.filter((heading) => heading.depth >= 2);
  if (items.length === 0) return null;
  return (
    <aside className="rail" aria-label="On this page">
      <h2 className="toc__title">On this page</h2>
      <ul className="toc">
        {items.map((heading) => (
          <li key={heading.id} className={heading.depth >= 3 ? "toc--h3" : undefined}>
            <a href={`#${heading.id}`}>{heading.text}</a>
          </li>
        ))}
      </ul>
    </aside>
  );
}
