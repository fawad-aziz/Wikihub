import { pageHref, type Crumb } from "../lib/page";

/** Breadcrumb trail for the current page (FR-21); the last crumb is plain. */
export function Breadcrumbs({ items }: { items: Crumb[] }) {
  if (items.length === 0) return null;
  return (
    <ol className="crums" aria-label="Breadcrumb">
      {items.map((item, index) => {
        const last = index === items.length - 1;
        return (
          <li key={item.path} aria-current={last ? "page" : undefined}>
            {last ? <span>{item.title}</span> : <a href={pageHref(item.path)}>{item.title}</a>}
          </li>
        );
      })}
    </ol>
  );
}
