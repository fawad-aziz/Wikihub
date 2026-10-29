import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../../lib/store";
import { walkPath } from "../../../../lib/page";
import { WikiShell } from "../../../../components/WikiShell";
import { Editor } from "../../../../components/Editor";
import { savePageAction } from "../../../../actions/save";

export const dynamic = "force-dynamic";

/** Edit a page: markdown editor with live preview and conflict handling (FR-05). */
export default async function EditPage({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const page = walkPath(params.path, treeOf(meta), meta.redirects);
  if (page === null) notFound();
  const file = await store.readFile(`${page.path}.md`);
  return (
    <WikiShell tree={treeOf(meta)} currentPath={page.path}>
      <Editor
        path={page.path}
        title={page.title}
        initialContent={file.content}
        sha={file.sha}
        onSave={savePageAction}
      />
    </WikiShell>
  );
}
