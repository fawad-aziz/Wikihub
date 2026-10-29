import { notFound } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../../../../lib/store";
import { walkPath } from "../../../../lib/page";

export const dynamic = "force-dynamic";

/** New page under a parent; the editor lands in M12. */
export default async function NewPageUnder({ params }: { params: { path: string[] } }) {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const parent = walkPath(params.path, treeOf(meta), meta.redirects);
  if (parent === null) notFound();
  return (
    <main id="main-content" className="wikihub-main">
      <h1>New page under {parent.title}</h1>
      <p>The editor (Markdown, live preview, conflict handling) lands in milestone M12.</p>
      <p>
        <a href="/">Browse the wiki</a>
      </p>
    </main>
  );
}
