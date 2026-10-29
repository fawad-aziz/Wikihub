import { conflict, fileNameToTitle } from "@wikihub/core";
import type { Author, WikiStore, WriteResult } from "@wikihub/storage";
import { baseOf, resolvePagePath } from "./common.js";

export interface UpdateOptions {
  /** Page path, title, or pageId. */
  ref: string;
  content: string;
  /** Blob SHA returned by `wikihub read`; a mismatch raises a conflict. */
  ifSha: string;
  message?: string;
  /** Request a pull request instead of a direct commit (FR-25). */
  pr?: boolean;
  author: Author;
}

export interface UpdateResult {
  path: string;
  sha: string;
  commit: string | null;
  pr: WriteResult["pr"];
  /** Set when --pr was requested but the store commits directly. */
  warning?: string;
}

/** Replaces a page body in one commit; --if-sha guards against clobbering
 *  a concurrent edit (FR-05). */
export async function opUpdate(store: WikiStore, opts: UpdateOptions): Promise<UpdateResult> {
  const path = await resolvePagePath(store, opts.ref);
  const { sha } = await store.readFile(`${path}.md`);
  if (sha !== opts.ifSha) throw conflict(opts.ifSha, sha, { path });
  const head = await store.head();
  const message = opts.message ?? `Update page "${fileNameToTitle(baseOf(path))}"`;
  const result = await store.writeFiles({
    baseSha: head,
    writes: { [`${path}.md`]: opts.content },
    deletes: [],
    message,
    author: opts.author,
    pr: opts.pr,
  });
  const { sha: newSha } = await store.readFile(`${path}.md`);
  const warning =
    opts.pr && !store.capabilities.pr
      ? "Store does not support PR mode; committed directly."
      : undefined;
  return {
    path,
    sha: newSha,
    commit: result.commit,
    pr: result.pr,
    ...(warning ? { warning } : {}),
  };
}
