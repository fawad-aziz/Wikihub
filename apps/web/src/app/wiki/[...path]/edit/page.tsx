import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../../lib/store";
import { walkPath } from "../../../../lib/page";

export const dynamic = "force-dynamic";

/** Edit a page; the editor lands in M12. */
export default async function EditPage({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const page = walkPath(params.path, treeOf(meta), meta.redirects);
  if (page === null) notFound();
  return (
    <main id="main-content" className="wikihub-main">
      <h1>Edit {page.title}</h1>
      <p>The editor (Markdown, live preview, conflict handling) lands in milestone M12.</p>
      <p>
        <a href="/">Browse the wiki</a>
      </p>
    </main>
  );
}
