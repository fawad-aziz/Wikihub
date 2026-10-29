/**
 * Link classification and rewriting for wiki pages (PRD FR-06, section 4).
 * All helpers are pure and operate on markdown text.
 */

export type LinkKind =
  "relative" | "wiki-absolute" | "attachment" | "pageId" | "external" | "anchor";

export interface ExtractedLink {
  href: string;
  kind: LinkKind;
  line: number;
  isImage: boolean;
  text: string;
}

const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;
const LINK_RE = /(!?)\[([^\]]*)\]\(([^()]+)\)/g;
const AUTOLINK_RE = /<((?:https?:|mailto:)[^<>\s]+)>/g;

/** Classifies a link target (PRD FR-06). */
export function classifyHref(href: string): LinkKind {
  if (href.startsWith("#")) return "anchor";
  if (/[?&]pageId=/.test(href)) return "pageId";
  if (href.startsWith("/.attachments/")) return "attachment";
  if (href.startsWith("/wiki/")) return "wiki-absolute";
  if (SCHEME.test(href)) return "external";
  if (href.startsWith("/")) return "wiki-absolute";
  return "relative";
}

/** Strips an optional `<...>` wrapper and a trailing quoted link title. */
function cleanHref(raw: string): string {
  let h = raw.trim();
  if (h.startsWith("<")) {
    const gt = h.indexOf(">");
    if (gt !== -1) return h.slice(1, gt);
  }
  const m = h.match(/^(.*?)\s+["'][^"']*["']$/);
  if (m) h = m[1]!;
  return h.trim();
}

/** Removes single-backtick inline code spans from a line. */
function removeInlineCode(line: string): string {
  return line.replace(/`[^`]*`/g, "");
}

/** Returns the leading fence character (backtick or tilde) of a line, if any. */
function fenceChar(line: string): string | null {
  const m = line.match(/^\s*(`{3,}|~{3,})/);
  return m ? (m[1]! as string).charAt(0) : null;
}

/**
 * Extracts markdown links, images and autolinks, skipping content inside
 * fenced code blocks and inline code spans. Fence markers match on their
 * leading character so a backtick fence is not closed by a tilde line (and
 * vice versa). Results are in document order.
 */
export function extractLinks(markdown: string): ExtractedLink[] {
  const lines = markdown.split(/\r?\n/);
  const out: ExtractedLink[] = [];
  let fence: string | null = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const ch = fenceChar(line);
    if (ch !== null) {
      if (fence === null) fence = ch;
      else if (fence === ch) fence = null;
      continue;
    }
    if (fence !== null) continue;
    const scannable = removeInlineCode(line);
    const found: Array<{ index: number; link: ExtractedLink }> = [];
    const covered: Array<[number, number]> = [];
    LINK_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = LINK_RE.exec(scannable))) {
      const href = cleanHref(m[3]!);
      found.push({
        index: m.index,
        link: {
          href,
          kind: classifyHref(href),
          line: i + 1,
          isImage: m[1] === "!",
          text: m[2] ?? "",
        },
      });
      covered.push([m.index, m.index + m[0].length]);
    }
    AUTOLINK_RE.lastIndex = 0;
    let a: RegExpExecArray | null;
    while ((a = AUTOLINK_RE.exec(scannable))) {
      const hit = a;
      if (covered.some(([s, e]) => hit.index >= s && hit.index < e)) continue;
      const href = hit[1]!;
      found.push({
        index: hit.index,
        link: { href, kind: classifyHref(href), line: i + 1, isImage: false, text: href },
      });
    }
    found.sort((x, y) => x.index - y.index);
    for (const f of found) out.push(f.link);
  }
  return out;
}

/**
 * Joins a base directory with a relative path, leniently popping `..` segments.
 * (Used for resolving relative links; distinct from the strict normalizer.)
 */
export function joinPaths(base: string, rel: string): string {
  const parts = (base ? base.split("/") : []).concat(rel.split("/"));
  const out: string[] = [];
  for (const seg of parts) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") {
      out.pop();
      continue;
    }
    out.push(seg);
  }
  return out.join("/");
}

/** Computes the relative path from `fromDir` to `target` using `..` as needed. */
export function relativePath(fromDir: string, target: string): string {
  const f = fromDir ? fromDir.split("/") : [];
  const t = target.split("/");
  let i = 0;
  while (i < f.length && i < t.length && f[i] === t[i]) i++;
  const parts: string[] = [];
  for (let k = 0; k < f.length - i; k++) parts.push("..");
  parts.push(...t.slice(i));
  if (parts.length === 0) return baseName(target);
  return parts.join("/");
}

function baseName(path: string): string {
  const i = path.lastIndexOf("/");
  return i === -1 ? path : path.slice(i + 1);
}

/**
 * Relative href from `basePath` (the directory of the page containing the
 * link) to the page `page`, computed against the page's `.md` file so that a
 * page whose own folder is `basePath` is addressed with `../` (a link from
 * `Setup-Guide/Tools.md` back to `Setup-Guide.md` is `../Setup-Guide.md`).
 * The trailing `.md` is kept only when `keepMd` is true.
 */
function relativePageHref(basePath: string, page: string, keepMd: boolean): string {
  const rel = relativePath(basePath, `${page}.md`);
  return keepMd ? rel : rel.replace(/\.md$/, "");
}

/** Returns the `#anchor` suffix of an href (empty when there is none). */
function anchorOf(href: string): string {
  const h = href.indexOf("#");
  return h === -1 ? "" : href.slice(h);
}

/**
 * Resolves a link to a wiki page path (without `.md`) or null. Only
 * `wiki-absolute` (`/wiki/...`) and `relative` links resolve; relative links
 * are joined onto `basePath` (the directory of the page containing the link).
 */
export function resolveWikiTarget(href: string, basePath = ""): string | null {
  const kind = classifyHref(href);
  if (kind !== "wiki-absolute" && kind !== "relative") return null;
  let body = href;
  const hash = body.indexOf("#");
  if (hash !== -1) body = body.slice(0, hash);
  body = kind === "wiki-absolute" ? body.replace(/^\/+wiki\//, "") : joinPaths(basePath, body);
  const path = body.replace(/\.md$/, "");
  return path === "" ? null : path;
}

/**
 * Rewrites links that resolve to `fromPath` (or a page under it) so that they
 * resolve to `toPath` instead. The link kind is preserved (absolute links keep
 * their `/wiki/` prefix; relative links are recomputed from `basePath`), along
 * with any `.md` suffix and `#anchor`. Links inside code fences are untouched.
 *
 * For any markdown that contains no pre-existing link to `toPath`, a rewrite
 * followed by the inverse rewrite returns the original text.
 */
export function rewriteLinks(
  markdown: string,
  fromPath: string,
  toPath: string,
  basePath = "",
): string {
  const lines = markdown.split(/\r?\n/);
  const out: string[] = [];
  let fence: string | null = null;
  for (const line of lines) {
    const ch = fenceChar(line);
    if (ch !== null) {
      if (fence === null) fence = ch;
      else if (fence === ch) fence = null;
      out.push(line);
      continue;
    }
    if (fence !== null) {
      out.push(line);
      continue;
    }
    out.push(rewriteLine(line, fromPath, toPath, basePath));
  }
  return out.join("\n");
}

function rewriteLine(line: string, fromPath: string, toPath: string, basePath: string): string {
  return line.replace(LINK_RE, (full, bang: string, text: string, raw: string) => {
    const href = cleanHref(raw);
    const resolved = resolveWikiTarget(href, basePath);
    if (resolved === null) return full;
    if (resolved !== fromPath && !resolved.startsWith(fromPath + "/")) return full;
    const offset = resolved === fromPath ? "" : resolved.slice(fromPath.length + 1);
    const target = toPath + (offset ? `/${offset}` : "");
    const kind = classifyHref(href);
    const anchor = anchorOf(href);
    const body = anchor === "" ? href : href.slice(0, -anchor.length);
    const withMd = body.endsWith(".md") ? ".md" : "";
    const newHref =
      kind === "wiki-absolute"
        ? `/wiki/${target}${withMd}${anchor}`
        : `${relativePageHref(basePath, target, withMd !== "")}${anchor}`;
    return `${bang}[${text}](${newHref})`;
  });
}
