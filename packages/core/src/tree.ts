import { fileNameToTitle, titleToFileName } from "./codec.js";
import { parseOrder } from "./order.js";

/** A node in the page tree. `path` is the wiki-relative path without `.md`. */
export interface PageNode {
  name: string;
  title: string;
  path: string;
  children: PageNode[];
}

function baseOf(file: string): string {
  const i = file.lastIndexOf("/");
  const base = i === -1 ? file : file.slice(i + 1);
  return base.replace(/\.md$/, "");
}

function dirOf(file: string): string {
  const i = file.lastIndexOf("/");
  return i === -1 ? "" : file.slice(0, i);
}

function isPageFile(file: string): boolean {
  if (!file.endsWith(".md")) return false;
  for (const seg of file.split("/")) {
    if (seg === ".git" || seg === ".attachments") return false;
    if (seg.startsWith(".")) return false;
  }
  return true;
}

/**
 * Builds a nested page tree from a flat list of `.md` file paths and the
 * per-directory `.order` lists. `orders` is keyed by directory path with `""`
 * for the root. Listed pages come first (in `.order` order), unlisted pages
 * follow alphabetically. A name in `.order` with no matching file is ignored;
 * non-`.md`, hidden, and config files are excluded. A page's children come from
 * the sibling folder that shares the page's path.
 * pages but has no same-name page appears as a folder node: in its `.order`
 * position when listed, otherwise after the unlisted pages.
 */
export function buildTree(files: string[], orders: Record<string, string> = {}): PageNode[] {
  const valid = files.filter((f) => isPageFile(f));
  const byDir = new Map<string, string[]>();
  for (const f of valid) {
    const d = dirOf(f);
    const arr = byDir.get(d);
    if (arr) arr.push(f);
    else byDir.set(d, [f]);
  }
  const orderMap: Record<string, string[]> = {};
  for (const key of Object.keys(orders)) orderMap[key] = parseOrder(orders[key]!);
  return buildDir("", byDir, orderMap);
}

function buildDir(
  dir: string,
  byDir: Map<string, string[]>,
  orderMap: Record<string, string[]>,
): PageNode[] {
  const files = byDir.get(dir) ?? [];
  const byName = new Map<string, string>();
  for (const f of files) byName.set(baseOf(f), f);
  const subDirs = subDirNames(dir, byDir);
  const order = orderMap[dir] ?? [];
  const out: PageNode[] = [];
  const used = new Set<string>();
  for (const name of order) {
    const isPage = byName.has(name);
    const isFolder = !isPage && subDirs.has(name);
    if ((isPage || isFolder) && !used.has(name)) {
      out.push(
        isPage ? makeNode(dir, name, byDir, orderMap) : makeFolderNode(dir, name, byDir, orderMap),
      );
      used.add(name);
    }
  }
  const unlisted = [...byName.keys()]
    .filter((n) => !used.has(n))
    .sort((a, b) => a.localeCompare(b));
  for (const name of unlisted) {
    out.push(makeNode(dir, name, byDir, orderMap));
    used.add(name);
  }
  const unlistedFolders = [...subDirs]
    .filter((n) => !used.has(n))
    .sort((a, b) => a.localeCompare(b));
  for (const name of unlistedFolders) out.push(makeFolderNode(dir, name, byDir, orderMap));
  return out;
}

/** Immediate sub-directory names of `dir` that hold at least one page. */
function subDirNames(dir: string, byDir: Map<string, string[]>): Set<string> {
  const prefix = dir === "" ? "" : `${dir}/`;
  const out = new Set<string>();
  for (const key of byDir.keys()) {
    if (key === dir || !key.startsWith(prefix)) continue;
    const rest = key.slice(prefix.length);
    if (rest.indexOf("/") === -1) out.add(rest);
  }
  return out;
}

function makeNode(
  dir: string,
  name: string,
  byDir: Map<string, string[]>,
  orderMap: Record<string, string[]>,
): PageNode {
  const path = dir === "" ? name : `${dir}/${name}`;
  return {
    name,
    title: fileNameToTitle(name),
    path,
    children: byDir.has(path) ? buildDir(path, byDir, orderMap) : [],
  };
}

function makeFolderNode(
  dir: string,
  name: string,
  byDir: Map<string, string[]>,
  orderMap: Record<string, string[]>,
): PageNode {
  const path = dir === "" ? name : `${dir}/${name}`;
  return {
    name,
    title: fileNameToTitle(name),
    path,
    children: buildDir(path, byDir, orderMap),
  };
}

/** Finds a node by its wiki-relative path (without `.md`), searching recursively. */
export function findPage(nodes: PageNode[], path: string): PageNode | null {
  for (const node of nodes) {
    if (node.path === path) return node;
    const found = findPage(node.children, path);
    if (found) return found;
  }
  return null;
}

/**
 * Resolves a link target to a wiki path (without `.md`). Strips a `/wiki/`
 * prefix, any `.md` suffix and `#anchor`/query, and maps numeric `?pageId=` or
 * bare-id references through the redirects table. Returns null when unresolvable.
 */
export function resolveRefPath(ref: string, redirects: Record<string, string> = {}): string | null {
  let r = ref;
  const hash = r.indexOf("#");
  if (hash !== -1) r = r.slice(0, hash);
  const q = r.indexOf("?");
  if (q !== -1) r = r.slice(0, q);
  r = r.replace(/^\/+/, "");
  if (r.startsWith("wiki/")) r = r.slice("wiki/".length);
  if (r.endsWith(".md")) r = r.slice(0, -3);
  if (r === "") return null;
  if (/^\d+$/.test(r)) {
    const mapped = redirects[r];
    if (!mapped) return null;
    return mapped
      .replace(/^\/+/, "")
      .replace(/^wiki\//, "")
      .replace(/\.md$/, "");
  }
  return r;
}

/** Resolves a reference to a PageNode via path, encoded title, or redirects. */
export function resolveRef(
  ref: string,
  nodes: PageNode[],
  redirects: Record<string, string> = {},
): PageNode | null {
  const path = resolveRefPath(ref, redirects);
  if (path === null) return null;
  const direct = findPage(nodes, path);
  if (direct) return direct;
  try {
    return findPage(nodes, titleToFileName(path));
  } catch {
    return null;
  }
}
