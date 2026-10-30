import { pageHref } from "../lib/page";

export interface Backlink {
  title: string;
  path: string;
}

/** The pages that link to the current page (FR-22). */
export function BacklinksView({ links }: { links: Backlink[] }) {
  return (
    <section className="wikihub-backlinks">
      <h2 className="wikihub-backlinks-title">Links to this page</h2>
      {links.length === 0 ? (
        <p className="wikihub-backlinks-empty">No links to this page</p>
      ) : (
        <ul className="wikihub-backlinks-list">
          {links.map((link) => (
            <li key={link.path}>
              <a href={pageHref(link.path)}>{link.title}</a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
