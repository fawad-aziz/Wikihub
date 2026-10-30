import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../../lib/store";
import { pageHref, walkPath } from "../../../../lib/page";
import { pageDiff, pageHistory } from "../../../../lib/history";
import { WikiShell } from "../../../../components/WikiShell";
import { HistoryView } from "../../../../components/HistoryView";

export const dynamic = "force-dynamic";

/**
 * History tab for one page (FR-12): the commit list from the Git log and,
 * with ?from= and ?to=, the highlighted diff between two revisions.
 */
export default async function PageHistory({
  params,
  searchParams,
}: {
  params: { path: string[] };
  searchParams: { from?: string; to?: string };
}) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  const node = walkPath(params.path, tree, meta.redirects);
  if (node === null) notFound();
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
      <div className="wikihub-tabs">
        <a className="wikihub-tab" href={pageHref(node.path)}>
          Page
        </a>
        <span className="wikihub-tab wikihub-tab-active">History</span>
      </div>
      <HistoryView title={node.title} entries={entries} diff={diff} />
    </WikiShell>
  );
}
