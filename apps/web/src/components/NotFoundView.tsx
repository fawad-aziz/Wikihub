import { pageHref, type PageSuggestion } from "../lib/page";

interface NotFoundViewProps {
  query: string;
  suggestions: PageSuggestion[];
}

/** 404 body with title suggestions (FR-03). */
export function NotFoundView({ query, suggestions }: NotFoundViewProps) {
  return (
    <main id="main-content" className="main">
      <div className="page page--single">
        <div className="empty">
          <h1>Page not found</h1>
          {query !== "" && (
            <p>
              No page matches <code>{query}</code>.
            </p>
          )}
          {suggestions.length > 0 ? (
            <>
              <h2>Did you mean?</h2>
              <ul className="link-list">
                {suggestions.map((s) => (
                  <li key={s.path}>
                    <a href={pageHref(s.path)}>{s.title}</a>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>
              <a href="/">Go to the wiki home</a>
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
