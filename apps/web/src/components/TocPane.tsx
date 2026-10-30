import type { Heading } from "@wikihub/markdown";

/**
 * The on-page table of contents pane (FR-21): heading anchors from the
 * render result, hiding itself when the page has no sub-headings.
 */
export function TocPane({ headings }: { headings: Heading[] }) {
  const items = headings.filter((heading) => heading.depth >= 2);
  if (items.length === 0) return null;
  return (
    <nav aria-label="Table of contents" className="wikihub-toc-pane">
      <h2 className="wikihub-toc-pane-title">On this page</h2>
      <ul>
        {items.map((heading) => (
          <li key={heading.id} className={`wikihub-toc-depth-${heading.depth}`}>
            <a href={`#${heading.id}`}>{heading.text}</a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
