import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../lib/store";
import { pageHref, walkPath } from "../../../lib/page";
import { renderPage } from "../../../lib/render";
import { WikiShell } from "../../../components/WikiShell";
import { PageRenderer } from "../../../components/PageRenderer";

export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: { params: { path: string[] } }) {
  try {
    const store = await getStore();
    const meta = await readWikiMeta(store);
    const node = walkPath(params.path, treeOf(meta), meta.redirects);
    if (node !== null) return { title: node.title };
  } catch {
    // Store unavailable: fall back to the default title.
  }
  return { title: "Page not found" };
}

/** Renders one wiki page by its title path (PRD FR-02, FR-03) with edit/new links. */
export default async function WikiPage({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  const node = walkPath(params.path, tree, meta.redirects);
  if (node === null) notFound();
  const page = await renderPage(store, tree, meta.redirects, node);
  return (
    <WikiShell tree={tree} currentPath={node.path}>
      <div className="wikihub-page-actions">
        <a href={`${pageHref(node.path)}/edit`}>Edit</a>
        <a href={`${pageHref(node.path)}/new`}>New page under {node.title}</a>
      </div>
      <PageRenderer key={node.path} html={page.html} />
    </WikiShell>
  );
}
