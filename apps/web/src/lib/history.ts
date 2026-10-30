// M16: page history and revision diffs (FR-12). Thin wrappers over the
// store's log (renames are followed by the local store) and readFileAt.
import type { LogEntry, WikiStore } from "@wikihub/storage";
import { lineDiff, type DiffLine } from "./diff";

/** Commit history for one page, newest first. */
export async function pageHistory(store: WikiStore, path: string): Promise<LogEntry[]> {
  return store.log({ path: `${path}.md` });
}

/** The line diff between two revisions of a page; a missing side is empty. */
export async function pageDiff(
  store: WikiStore,
  path: string,
  fromSha: string,
  toSha: string,
): Promise<DiffLine[]> {
  const [from, to] = await Promise.all([
    store.readFileAt(`${path}.md`, fromSha),
    store.readFileAt(`${path}.md`, toSha),
  ]);
  return lineDiff(from ?? "", to ?? "");
}
