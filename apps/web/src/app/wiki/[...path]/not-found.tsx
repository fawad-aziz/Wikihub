import { readWikiMeta, treeOf } from "@wikihub/cli";
import { NotFoundView } from "../../../components/NotFoundView";
import { suggestTitles, type PageSuggestion } from "../../../lib/page";
import { getStore } from "../../../lib/store";

interface WikiNotFoundProps {
  params: { path?: string[] };
}

/** 404 for unknown wiki paths, with title suggestions (FR-03). */
export default async function WikiNotFound({ params }: WikiNotFoundProps) {
  const segments = params?.path ?? [];
  const query = segments.length > 0 ? (segments[segments.length - 1] ?? "") : "";
  let suggestions: PageSuggestion[] = [];
  try {
    const store = await getStore();
    const meta = await readWikiMeta(store);
    suggestions = suggestTitles(query, treeOf(meta));
  } catch {
    suggestions = [];
  }
  return <NotFoundView query={query} suggestions={suggestions} />;
}
