import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../lib/store";
import { WikiShell } from "../../../components/WikiShell";
import { NewPage } from "../../../components/NewPage";
import { createPageAction } from "../../../actions/create";

export const dynamic = "force-dynamic";

/** New top-level page (FR-04). */
export default async function NewPageAtRoot() {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  return (
    <WikiShell tree={tree} currentPath={null}>
      <NewPage tree={tree} parentPath="" parentTitle="" onCreate={createPageAction} />
    </WikiShell>
  );
}
