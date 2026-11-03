import { pageHref } from "../lib/page";

export interface Backlink {
  title: string;
  path: string;
}

/** The pages that link to the current page (FR-22), in the page footer. */
export function BacklinksView({ links }: { links: Backlink[] }) {
  return (
    <footer className="page-foot">
      <section>
        <h2>Links to this page</h2>
        {links.length === 0 ? (
          <p className="stamp">No links to this page</p>
        ) : (
          <ul className="link-list">
            {links.map((link) => (
              <li key={link.path}>
                <a href={pageHref(link.path)}>{link.title}</a>
              </li>
            ))}
          </ul>
        )}
      </section>
    </footer>
  );
}
