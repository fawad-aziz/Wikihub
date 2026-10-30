import { notFound } from "next/navigation";
import { findPage, type PageNode } from "@wikihub/core";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../lib/store";
import { breadcrumbs, pageHref, walkPath } from "../../../lib/page";
import { pageBacklinks } from "../../../lib/backlinks";
import { renderPage } from "../../../lib/render";
import { WikiShell } from "../../../components/WikiShell";
import { PageRenderer } from "../../../components/PageRenderer";
import { PageToolbar } from "../../../components/PageToolbar";
import { Breadcrumbs } from "../../../components/Breadcrumbs";
import { TocPane } from "../../../components/TocPane";
import { BacklinksView } from "../../../components/BacklinksView";
import { movePageAction, previewMoveAction } from "../../../actions/move";
import { deletePageAction } from "../../../actions/delete";
import { reorderAction } from "../../../actions/reorder";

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

/**
 * Renders one wiki page by its title path (PRD FR-02, FR-03) with the
 * per-page toolbar (edit, new, move, delete) and a reorderable tree.
 */
export default async function WikiPage({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  const node = walkPath(params.path, tree, meta.redirects);
  if (node === null) notFound();
  const page = await renderPage(store, tree, meta.redirects, node);
  const backlinkLinks = (await pageBacklinks(store, node.path))
    .map((p) => findPage(tree, p))
    .filter((n): n is PageNode => n !== null)
    .map((n) => ({ title: n.title, path: n.path }));
  return (
    <WikiShell tree={tree} currentPath={node.path} onReorder={reorderAction}>
      <Breadcrumbs items={breadcrumbs(tree, node.path)} />
      <div className="wikihub-tabs">
        <span className="wikihub-tab wikihub-tab-active">Page</span>
        <a className="wikihub-tab" href={`${pageHref(node.path)}/history`}>
          History
        </a>
      </div>
      <PageToolbar
        title={node.title}
        path={node.path}
        tree={tree}
        children={node.children.map((child) => ({ title: child.title, path: child.path }))}
        onPreviewMove={previewMoveAction}
        onMove={movePageAction}
        onDelete={deletePageAction}
      />
      <TocPane headings={page.headings} />
      <PageRenderer key={node.path} html={page.html} />
      <BacklinksView links={backlinkLinks} />
    </WikiShell>
  );
}
