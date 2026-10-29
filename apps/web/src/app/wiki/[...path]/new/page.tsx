import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../../lib/store";
import { walkPath } from "../../../../lib/page";
import { WikiShell } from "../../../../components/WikiShell";
import { NewPage } from "../../../../components/NewPage";
import { createPageAction } from "../../../../actions/create";

export const dynamic = "force-dynamic";

/** New page under the named parent (FR-04). */
export default async function NewPageUnder({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const tree = treeOf(meta);
  const parent = walkPath(params.path, tree, meta.redirects);
  if (parent === null) notFound();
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
