import {
  conflict,
  fileNameToTitle,
  invalidTitle,
  notFound,
  normalizeWikiPath,
  removeFromOrder,
  resolveRef,
  rewriteLinks,
  serializeOrder,
  titleToFileName,
  validateTitle,
} from "@wikihub/core";
import type { Author, WikiStore, WriteResult } from "@wikihub/storage";
import { baseOf, dirOf, readWikiMeta, resolveRefInMeta, treeOf, type WikiMeta } from "./common.js";

export interface MoveOptions {
  /** Page path, title, or pageId to move. */
  ref: string;
  /** Destination folder: a page whose folder is the target, or "" for root. */
  to: string;
  /** New title (rename). */
  title?: string;
  message?: string;
  author: Author;
}

/** The file-level plan for a move, shared by opMove and opPreviewMove. */
export interface MovePlan {
  moved: { from: string; to: string };
  /** Pages whose content changed because inbound links were rewritten. */
  rewritten: string[];
  writes: Record<string, string>;
  deletes: string[];
}

export interface MoveResult {
  moved: { from: string; to: string };
  rewritten: string[];
  sha: string;
  commit: string | null;
  pr: WriteResult["pr"];
}

/**
 * Plans a rename/move: remaps the page and its subtree, updates both
 * .order files (preserving the page's index), and rewrites every link that
 * resolves to the old path (FR-06). Pure: no store access.
 */
export function planMove(
  meta: WikiMeta,
  from: string,
  to: string,
  newTitle: string | undefined,
  headSha: string,
): MovePlan {
  const newBase = newTitle !== undefined ? titleToFileName(newTitle) : baseOf(from);
  const toDir = resolveDestDir(meta, to);
  const toPath = toDir === "" ? newBase : `${toDir}/${newBase}`;
  if (toPath === from)
    return { moved: { from, to: toPath }, rewritten: [], writes: {}, deletes: [] };

  const subtree = Object.keys(meta.pages)
    .filter((p) => p === from || p.startsWith(`${from}/`))
    .sort();
  for (const p of subtree) {
    const target = remap(p, from, toPath);
    if (target !== p && meta.pages[target] !== undefined) {
      throw conflict(headSha, headSha, { reason: "already_exists", path: target });
    }
  }

  const writes: Record<string, string> = {};
  const deletes: string[] = [];
  const rewritten: string[] = [];

  const fromDir = dirOf(from);
  const toDirFinal = dirOf(toPath);
  const fromOrderFile = orderFileOf(fromDir);
  const toOrderFile = orderFileOf(toDirFinal);
  const oldBase = baseOf(from);
  const currentOrder = meta.orders[fromDir] ?? [];
  const sourceIndex = currentOrder.indexOf(oldBase);
  const fromOrder = removeFromOrder(currentOrder, oldBase);
  let destOrder = fromDir === toDirFinal ? fromOrder : (meta.orders[toDirFinal] ?? []).slice();
  if (!destOrder.includes(newBase)) {
    const idx = sourceIndex >= 0 ? Math.min(sourceIndex, destOrder.length) : destOrder.length;
    const copy = destOrder.slice();
    copy.splice(idx, 0, newBase);
    destOrder = copy;
  }
  const applyOrder = (file: string, list: string[]): void => {
    const text = serializeOrder(list);
    const dir = file.slice(0, -".order".length).replace(/\/$/, "");
    const current = meta.orders[dir] === undefined ? "" : serializeOrder(meta.orders[dir]);
    if (text === "") {
      if (current !== "") deletes.push(file);
      return;
    }
    if (text !== current) writes[file] = text;
  };
  if (fromDir === toDirFinal) applyOrder(fromOrderFile, destOrder);
  else {
    applyOrder(fromOrderFile, fromOrder);
    applyOrder(toOrderFile, destOrder);
  }

  for (const p of Object.keys(meta.pages).sort()) {
    const content = meta.pages[p]!;
    const isMoved = p === from || p.startsWith(`${from}/`);
    if (isMoved) {
      const target = remap(p, from, toPath);
      const next = rewriteLinks(content, from, toPath, dirOf(target));
      if (next !== content) rewritten.push(p);
      writes[`${target}.md`] = next;
      if (target !== p) deletes.push(`${p}.md`);
    } else {
      const next = rewriteLinks(content, from, toPath, dirOf(p));
      if (next !== content) {
        rewritten.push(p);
        writes[`${p}.md`] = next;
      }
    }
  }

  const subOrder = meta.orders[from];
  if (subOrder !== undefined) {
    const text = serializeOrder(subOrder);
    if (text !== "") writes[`${toPath}/.order`] = text;
    deletes.push(`${from}/.order`);
  }

  return { moved: { from, to: toPath }, rewritten, writes, deletes };
}

function remap(p: string, from: string, toPath: string): string {
  return p === from ? toPath : `${toPath}/${p.slice(from.length + 1)}`;
}

function orderFileOf(dir: string): string {
  return dir === "" ? ".order" : `${dir}/.order`;
}

function resolveDestDir(meta: WikiMeta, to: string): string {
  if (to === "") return "";
  const node = resolveRef(to, treeOf(meta), meta.redirects);
  if (node !== null) return node.path;
  const asDir = normalizeWikiPath(to);
  const hasPageUnder = Object.keys(meta.pages).some(
    (p) => p === asDir || p.startsWith(`${asDir}/`),
  );
  if (!hasPageUnder) throw notFound(to);
  return asDir;
}

/** Moves a page (and its subtree) with link rewriting, in one commit (FR-06). */
export async function opMove(store: WikiStore, opts: MoveOptions): Promise<MoveResult> {
  if (opts.title !== undefined) {
    const check = validateTitle(opts.title);
    if (!check.ok) throw invalidTitle(check.reason ?? "unknown");
  }
  const meta = await readWikiMeta(store);
  const head = await store.head();
  const from = resolveRefInMeta(meta, opts.ref);
  const plan = planMove(meta, from, opts.to, opts.title, head);
  const message = opts.message ?? `Move "${fileNameToTitle(baseOf(from))}" to ${plan.moved.to}`;
  const result = await store.writeFiles({
    baseSha: head,
    writes: plan.writes,
    deletes: plan.deletes,
    message,
    author: opts.author,
  });
  return {
    moved: plan.moved,
    rewritten: plan.rewritten,
    sha: result.sha,
    commit: result.commit,
    pr: result.pr,
  };
}

/** Dry run of a move: returns the plan without writing (used by the web UI). */
export async function opPreviewMove(store: WikiStore, opts: MoveOptions): Promise<MovePlan> {
  const meta = await readWikiMeta(store);
  const head = await store.head();
  const from = resolveRefInMeta(meta, opts.ref);
  return planMove(meta, from, opts.to, opts.title, head);
}
