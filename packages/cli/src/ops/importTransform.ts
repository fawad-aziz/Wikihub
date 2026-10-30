// M19: the pure transform step of `wikihub import ado` (PRD section 7,
// step 3). pageId links become relative wiki links, #1234 work item
// references become full ADO work item links, and @<GUID> mentions become
// names. Code fences and inline code are never touched. No I/O (core rule).
import { relativePath } from "@wikihub/core";

export interface TransformIssue {
  kind: "pageId" | "mention";
  /** The unresolvable reference (page id or GUID, as found). */
  ref: string;
}

export interface TransformOptions {
  /** ADO page id -> wiki path (without `.md`) for pageId link rewrites. */
  redirects?: Record<string, string>;
  /** ADO base url (https://dev.azure.com/{org}/{project}) enabling #1234. */
  workItemBase?: string;
  /** Lower-cased user GUID -> display name. */
  users?: Record<string, string>;
}

export interface TransformResult {
  markdown: string;
  /** References that could not be resolved and were left as-is. */
  issues: TransformIssue[];
}

const PAGE_ID_LINK = /\]\(([^()\s]+[?&]pageId=(\d+)[^()\s]*)\)/g;
const GUID = "[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}";
const MENTION = new RegExp(`@(?:\\{(${GUID})\\}|<(${GUID})>)`, "g");
const WORK_ITEM = /(?<![\w/(])#(\d{2,})/g;
const INLINE_CODE = /(`[^`]*`)/g;

/** Returns the leading fence character (backtick or tilde) of a line, if any. */
function fenceChar(line: string): string | null {
  const m = line.match(/^\s*(`{3,}|~{3,})/);
  return m ? (m[1] as string).charAt(0) : null;
}

/** Rewrites mapped `?pageId=N` link hrefs to relative wiki paths. */
function rewritePageIdLinks(
  line: string,
  basePath: string,
  redirects: Record<string, string>,
  issues: TransformIssue[],
): string {
  PAGE_ID_LINK.lastIndex = 0;
  return line.replace(PAGE_ID_LINK, (full, href: string, id: string) => {
    const target = redirects[id];
    if (target === undefined) {
      issues.push({ kind: "pageId", ref: id });
      return full;
    }
    const hash = href.indexOf("#");
    const anchor = hash === -1 ? "" : href.slice(hash);
    const rel = relativePath(basePath, `${target}.md`).replace(/\.md$/, "");
    return `](${rel}${anchor})`;
  });
}

/** Rewrites mapped @<GUID> / @{GUID} mentions to @Name. */
function rewriteMentions(
  line: string,
  users: Record<string, string>,
  issues: TransformIssue[],
): string {
  MENTION.lastIndex = 0;
  return line.replace(MENTION, (full, braced: string | undefined, angled: string | undefined) => {
    const guid = (braced ?? angled ?? "").toLowerCase();
    const name = users[guid];
    if (name === undefined) {
      issues.push({ kind: "mention", ref: guid });
      return full;
    }
    return `@${name}`;
  });
}

/** Rewrites #1234 references to ADO work item links, outside inline code. */
function rewriteWorkItems(line: string, base: string): string {
  const segments = line.split(INLINE_CODE);
  for (let i = 0; i < segments.length; i += 2) {
    WORK_ITEM.lastIndex = 0;
    segments[i] = segments[i]!.replace(
      WORK_ITEM,
      (_full, id: string) => `[#${id}](${base}/_workitems/edit/${id})`,
    );
  }
  return segments.join("");
}

function transformLine(
  line: string,
  basePath: string,
  opts: TransformOptions,
  issues: TransformIssue[],
): string {
  let out = rewritePageIdLinks(line, basePath, opts.redirects ?? {}, issues);
  out = rewriteMentions(out, opts.users ?? {}, issues);
  if (opts.workItemBase !== undefined) out = rewriteWorkItems(out, opts.workItemBase);
  return out;
}

/**
 * Transforms one page's markdown for import. `basePath` is the directory of
 * the page (wiki path, "" for root pages). Returns the new markdown plus the
 * references that could not be resolved.
 */
export function transformPage(
  markdown: string,
  basePath: string,
  opts: TransformOptions = {},
): TransformResult {
  const issues: TransformIssue[] = [];
  const lines = markdown.split("\n");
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
    lines[i] = transformLine(line, basePath, opts, issues);
  }
  return { markdown: lines.join("\n"), issues };
}
