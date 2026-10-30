import { pageHref, type Crumb } from "../lib/page";

/** Breadcrumb trail for the current page (FR-21); the last crumb is plain. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  if (items.length === 0) return null;
  return (
    <nav aria-label="Breadcrumb" className="wikihub-breadcrumbs">
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <span key={item.path}>
            {last ? (
              <span aria-current="page">{item.title}</span>
            ) : (
              <a href={pageHref(item.path)}>{item.title}</a>
            )}
            {!last && " / "}
          </span>
        );
      })}
    </nav>
  );
}
