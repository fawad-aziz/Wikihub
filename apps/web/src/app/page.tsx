import { redirect } from "next/navigation";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { getStore } from "../lib/store";
import { firstPage, pageHref } from "../lib/page";

export const dynamic = "force-dynamic";

/** The wiki root redirects to the first ordered page (PRD M9). */
export default async function IndexPage() {
  const store = await getStore();
  const meta = await readWikiMeta(store);
  const home = firstPage(treeOf(meta));
  if (home === null) {
    return (
      <main id="main-content" className="main">
        <div className="page page--single">
          <div className="empty">
            <h1>Wikihub</h1>
            <p>This wiki has no pages yet.</p>
          </div>
        </div>
      </main>
    );
  }
  redirect(pageHref(home.path));
}
