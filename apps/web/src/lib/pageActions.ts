// M13: server-side orchestration for move, delete and reorder (FR-06, FR-07,
// FR-08). Plain functions so they are unit-testable; the thin "use server"
// wrappers in src/actions/* resolve the session cookie and call these.
import { opDelete, opMove, opPreviewMove, readWikiMeta, type WikiMeta } from "@wikihub/cli";
import { serializeOrder } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import { authorOf, guardedActor, mapError } from "./actions";

/** Outcome of a move/delete: the affected page plus the commit metadata. */
export type PageActionResult =
  | { ok: true; path: string; sha: string; commit: string | null; children?: string[] }
  | { ok: false; status: 400 | 401 | 403 | 404 | 500 | 503; reason: string };

/** Outcome of a reorder: no path involved, only the commit metadata. */
export type ReorderResult =
  | { ok: true; sha: string; commit: string | null }
  | { ok: false; status: 400 | 401 | 403 | 404 | 500 | 503; reason: string };

/** Dry-run of a move: how many pages carry links that will be rewritten. */
export type MovePreview =
  | { ok: true; rewritten: number; target: string }
  | { ok: false; status: 400 | 401 | 403 | 404 | 500 | 503; reason: string };

export interface MoveArgs {
  /** Page path, title, or pageId to move. */
  ref: string;
  /** Destination folder: a page whose folder is the target, or "" for root. */
  to: string;
  /** New title (rename). */
  title?: string;
}

export interface ReorderArgs {
  /** Directory whose siblings are reordered; "" for the wiki root. */
  dir: string;
  /** New sibling order, as encoded page names. */
  order: string[];
}

/** Previews a move so the dialog can show the rewrite count (FR-06). */
export async function performMovePreview(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: MoveArgs,
): Promise<MovePreview> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const plan = await opPreviewMove(store, {
      ref: args.ref,
      to: args.to,
      title: args.title,
      author: authorOf(gate.actor),
    });
    return { ok: true, rewritten: plan.rewritten.length, target: plan.moved.to };
  } catch (err) {
    return mapError(err);
  }
}

/** Renames and/or moves a page with link rewriting, in one commit (FR-06). */
export async function performMove(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: MoveArgs,
): Promise<PageActionResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const result = await opMove(store, {
      ref: args.ref,
      to: args.to,
      title: args.title,
      author: authorOf(gate.actor),
    });
    return { ok: true, path: result.moved.to, sha: result.sha, commit: result.commit };
  } catch (err) {
    return mapError(err);
  }
}

export interface DeleteArgs {
  /** Page path, title, or pageId to delete. */
  ref: string;
}

/** Deletes a page and all of its sub-pages in one commit (FR-07). */
export async function performDelete(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: DeleteArgs,
): Promise<PageActionResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const result = await opDelete(store, { ref: args.ref, author: authorOf(gate.actor) });
    return {
      ok: true,
      path: result.deleted,
      children: result.children,
      sha: result.sha,
      commit: result.commit,
    };
  } catch (err) {
    return mapError(err);
  }
}

function isPermutation(current: string[], next: string[]): boolean {
  if (current.length !== next.length) return false;
  const seen = new Set<string>();
  for (const name of next) {
    if (seen.has(name) || !current.includes(name)) return false;
    seen.add(name);
  }
  return true;
}

function sameOrder(current: string[], next: string[]): boolean {
  if (current.length !== next.length) return false;
  return current.every((name, index) => name === next[index]);
}

function dirHasPage(meta: WikiMeta, dir: string, name: string): boolean {
  return meta.pages[dir === "" ? name : `${dir}/${name}`] !== undefined;
}

/** Rewrites one .order file; the commit touches nothing else (FR-08). */
export async function performReorder(
  store: WikiStore,
  env: NodeJS.ProcessEnv,
  cookieHeader: string | null,
  args: ReorderArgs,
): Promise<ReorderResult> {
  const gate = await guardedActor(env, cookieHeader, store);
  if ("error" in gate) return gate.error;
  try {
    const meta = await readWikiMeta(store);
    const head = await store.head();
    const dir = args.dir;
    if (dir !== "" && meta.pages[dir] === undefined) {
      return { ok: false, status: 404, reason: "Page not found" };
    }
    const current = meta.orders[dir] ?? [];
    // The drag-and-drop client sends the whole tree order, which includes
    // orphan pages (present in the tree, absent from .order). Reordering
    // only rearranges the ordered pages; orphans stay out of the file, and
    // names that exist in no tree are rejected with 400.
    if (!args.order.every((name) => dirHasPage(meta, dir, name))) {
      return {
        ok: false,
        status: 400,
        reason: "The page list changed since the tree was loaded",
      };
    }
    const order = args.order.filter((name) => current.includes(name));
    if (!isPermutation(current, order)) {
      return {
        ok: false,
        status: 400,
        reason: "The page list changed since the tree was loaded",
      };
    }
    if (sameOrder(current, order)) return { ok: true, sha: head, commit: null };
    const orderFile = dir === "" ? ".order" : `${dir}/.order`;
    const result = await store.writeFiles({
      baseSha: head,
      writes: { [orderFile]: serializeOrder(order) },
      deletes: [],
      message: `Reorder pages in ${dir === "" ? "the wiki root" : dir}`,
      author: authorOf(gate.actor),
    });
    return { ok: true, sha: result.sha, commit: result.commit };
  } catch (err) {
    return mapError(err);
  }
}
