import { notFound } from "next/navigation";
import { findPage, type PageNode } from "@wikihub/core";
import { getSnapshot } from "../../../lib/snapshot";
import type { WikiStore } from "@wikihub/storage";
import { getStore } from "../../../lib/store";
import { breadcrumbs, pageHref, walkPath } from "../../../lib/page";
import { pageBacklinks } from "../../../lib/backlinks";
import { renderPage } from "../../../lib/render";
import { pageDiff, pageHistory } from "../../../lib/history";
import { WikiShell } from "../../../components/WikiShell";
import { PageRenderer } from "../../../components/PageRenderer";
import { PageToolbar } from "../../../components/PageToolbar";
import { ReadOnlyBanner } from "../../../components/ReadOnlyBanner";
import { Breadcrumbs } from "../../../components/Breadcrumbs";
import { TocPane } from "../../../components/TocPane";
import { BacklinksView } from "../../../components/BacklinksView";
import { Editor } from "../../../components/Editor";
import { HistoryView } from "../../../components/HistoryView";
import { NewPage } from "../../../components/NewPage";
import { movePageAction, previewMoveAction } from "../../../actions/move";
import { deletePageAction } from "../../../actions/delete";
import { reorderAction } from "../../../actions/reorder";
import { savePageAction } from "../../../actions/save";
import { checkImpactAction, rateImpactAction } from "../../../actions/impact";
import { createPageAction } from "../../../actions/create";

export const dynamic = "force-dynamic";

/**
 * A single catch-all renders every wiki URL. Next.js cannot place a static
 * segment after a catch-all, so the trailing /edit, /history and /new views
 * are detected here instead of in nested route folders (FR-02..FR-05, FR-12).
 */
const VIEWS = new Set(["edit", "history", "new"]);

interface WikiRouteProps {
  params: { path: string[] };
  searchParams: { from?: string; to?: string };
}

/** Splits a trailing view segment (edit/history/new) off the page path. */
function splitView(segments: string[]): { view: string | null; pageSegments: string[] } {
  const last = segments[segments.length - 1];
  if (last !== undefined && VIEWS.has(last)) {
    return { view: last, pageSegments: segments.slice(0, -1) };
  }
  return { view: null, pageSegments: segments };
}

export async function generateMetadata({ params }: { params: { path: string[] } }) {
  try {
    const store = await getStore();
    const snapshot = await getSnapshot(store);
    const { pageSegments } = splitView(params.path);
    const node = walkPath(pageSegments, snapshot.tree, snapshot.meta.redirects);
    if (node !== null) return { title: node.title };
  } catch {
    // Store unavailable: fall back to the default title.
  }
  return { title: "Page not found" };
}

/** Edit view (FR-05): markdown editor with live preview and conflict handling. */
async function renderEdit(store: WikiStore, tree: PageNode[], node: PageNode) {
  const file = await store.readFile(`${node.path}.md`);
  return (
    <WikiShell tree={tree} currentPath={node.path}>
      <Editor
        path={node.path}
        title={node.title}
        initialContent={file.content}
        sha={file.sha}
        onSave={savePageAction}
        onCheckImpact={checkImpactAction}
        onRate={rateImpactAction}
      />
    </WikiShell>
  );
}

/** History view (FR-12): commit list and, with ?from=/?to=, a highlighted diff. */
async function renderHistory(
  store: WikiStore,
  tree: PageNode[],
  node: PageNode,
  searchParams: { from?: string; to?: string },
) {
  const entries = await pageHistory(store, node.path);
  let diff = null;
  if (searchParams.from !== undefined && searchParams.to !== undefined) {
    const known = new Set(entries.map((entry) => entry.sha));
    if (known.has(searchParams.from) && known.has(searchParams.to)) {
      diff = await pageDiff(store, node.path, searchParams.from, searchParams.to);
    }
  }
  return (
    <WikiShell tree={tree} currentPath={node.path}>
      <div className="page page--single">
        <article>
          <Breadcrumbs items={breadcrumbs(tree, node.path)} />
          <div className="page-head">
            <h1 className="page-title">{node.title}</h1>
          </div>
          <nav className="tabs" aria-label="Page views">
            <a className="tabs__tab" href={pageHref(node.path)}>
              Page
            </a>
            <span className="tabs__tab" aria-current="page">
              History
            </span>
          </nav>
          <HistoryView entries={entries} diff={diff} />
        </article>
      </div>
    </WikiShell>
  );
}

/** New-page-under view (FR-04): create a child of the named parent. */
function renderNew(tree: PageNode[], parent: PageNode) {
  return (
    <WikiShell tree={tree} currentPath={parent.path}>
      <NewPage
        tree={tree}
        parentPath={parent.path}
        parentTitle={parent.title}
        onCreate={createPageAction}
      />
    </WikiShell>
  );
}

/**
 * Renders one wiki page by its title path (PRD FR-02, FR-03) with the per-page
 * toolbar (edit, new, move, delete) and a reorderable tree, or the trailing
 * /edit, /history, /new view when the URL selects one.
 */
export default async function WikiPage({ params, searchParams }: WikiRouteProps) {
  const store = await getStore();
  const readOnly = store.storeStatus?.() === "degraded";
  const { meta, tree } = await getSnapshot(store);
  const { view, pageSegments } = splitView(params.path);

  if (view !== null) {
    const node = walkPath(pageSegments, tree, meta.redirects);
    if (node !== null) {
      if (readOnly && (view === "edit" || view === "new")) {
        return (
          <WikiShell tree={tree} currentPath={node.path}>
            <ReadOnlyBanner />
          </WikiShell>
        );
      }
      if (view === "edit") return await renderEdit(store, tree, node);
      if (view === "history") return await renderHistory(store, tree, node, searchParams);
      return renderNew(tree, node);
    }
    // Parent did not resolve: fall through and treat the full path as a page
    // (this keeps a page literally titled "edit", "history" or "new" readable).
  }

  const node = walkPath(params.path, tree, meta.redirects);
  if (node === null) notFound();
  const page = await renderPage(store, tree, meta.redirects, node);
  const backlinkLinks = (await pageBacklinks(store, node.path))
    .map((p) => findPage(tree, p))
    .filter((n): n is PageNode => n !== null)
    .map((n) => ({ title: n.title, path: n.path }));
  return (
    <WikiShell tree={tree} currentPath={node.path} onReorder={reorderAction}>
      <div className="page">
        <article>
          <Breadcrumbs items={breadcrumbs(tree, node.path)} />
          {readOnly ? (
            <ReadOnlyBanner />
          ) : (
            <div className="page-head">
              <PageToolbar
                title={node.title}
                path={node.path}
                tree={tree}
                children={node.children.map((child) => ({ title: child.title, path: child.path }))}
                onPreviewMove={previewMoveAction}
                onMove={movePageAction}
                onDelete={deletePageAction}
              />
            </div>
          )}
          <nav className="tabs" aria-label="Page views">
            <span className="tabs__tab" aria-current="page">
              Page
            </span>
            <a className="tabs__tab" href={`${pageHref(node.path)}/history`}>
              History
            </a>
          </nav>
          <PageRenderer key={node.path} html={page.html} />
          <BacklinksView links={backlinkLinks} />
        </article>
        <TocPane headings={page.headings} />
      </div>
    </WikiShell>
  );
}
