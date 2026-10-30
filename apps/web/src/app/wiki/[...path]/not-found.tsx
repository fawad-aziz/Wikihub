import { headers } from "next/headers";
import { readWikiMeta, treeOf } from "@wikihub/cli";
import { NotFoundView } from "../../../components/NotFoundView";
import { decodeUrlSegment, suggestTitles, type PageSuggestion } from "../../../lib/page";
import { getStore } from "../../../lib/store";

interface WikiNotFoundProps {
  params: { path?: string[] };
}

/**
 * The App Router (Next.js 14) does not pass catch-all params to the
 * not-found boundary, so the raw path is recovered from the header set by
 * the middleware (see middleware.ts).
 */
function queryFromHeader(): string {
  try {
    const raw = headers().get("x-wikihub-path") ?? "";
    const last = raw === "" ? "" : raw.slice(raw.lastIndexOf("/") + 1);
    return decodeUrlSegment(last);
  } catch {
    return "";
  }
}

/** 404 for unknown wiki paths, with title suggestions (FR-03). */
export default async function WikiNotFound({ params }: WikiNotFoundProps) {
  const segments = params?.path ?? [];
  let query = segments.length > 0 ? decodeUrlSegment(segments[segments.length - 1] ?? "") : "";
  if (query === "") query = queryFromHeader();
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
