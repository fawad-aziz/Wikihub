import { fileNameToTitle, titleToFileName, validateTitle } from "./codec.js";
import { extractLinks, resolveWikiTarget } from "./links.js";
import { resolveRefPath } from "./tree.js";
import { extractFrontMatter, validateFrontMatter } from "./frontmatter.js";
import * as yaml from "yaml";

export type LintSeverity = "error" | "warning";

/** The lint rules implemented by `wikihub lint` (PRD M7, section 6). */
export type LintRule =
  | "bad-naming"
  | "order-entry-missing-file"
  | "orphan-page"
  | "broken-link"
  | "missing-attachment"
  | "orphan-attachment"
  | "bad-front-matter";

export interface LintIssue {
  rule: LintRule;
  severity: LintSeverity;
  /** Page or file the issue was found on (wiki-relative, pages without `.md`). */
  path: string;
  message: string;
  /** Offending name, href, or file, when applicable. */
  detail?: string;
}

export interface LintInput {
  /** Page path (wiki-relative, without `.md`) -> markdown content. */
  pages: Record<string, string>;
  /** Directory ("" = root) -> parsed `.order` entries. */
  orders: Record<string, string[]>;
  /** Attachment file paths (with the `.attachments/` prefix). */
  attachments: string[];
  /** Content of redirects.json: pageId -> new path. */
  redirects?: Record<string, string>;
}

export interface LintReport {
  issues: LintIssue[];
  errors: number;
  warnings: number;
}

/** Trailing image size spec from the Wikihub image syntax (` =W`, ` =Wx`, ` =WxH`). */
const SIZE_SPEC = /\s+=\d+(?:x\d*)?$/;

function baseOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? p : p.slice(i + 1);
}

function dirOf(p: string): string {
  const i = p.lastIndexOf("/");
  return i === -1 ? "" : p.slice(0, i);
}

/**
 * Lints a wiki snapshot (PRD M7): page and folder naming, `.order`
 * consistency, broken links, missing attachments and orphan attachments.
 * Pure: the caller supplies every file's content. Issues are returned sorted
 * deterministically by (path, rule); ties keep document order (stable sort).
 */
export function lintWiki(input: LintInput): LintReport {
  const pages = input.pages;
  const orders = input.orders;
  const attachments = new Set(input.attachments);
  const redirects = input.redirects ?? {};
  const pagePaths = new Set(Object.keys(pages));
  const sorted = [...pagePaths].sort();
  const issues: LintIssue[] = [];

  const add = (
    rule: LintRule,
    severity: LintSeverity,
    path: string,
    message: string,
    detail?: string,
  ): void => {
    issues.push(
      detail === undefined
        ? { rule, severity, path, message }
        : { rule, severity, path, message, detail },
    );
  };

  const nameRoundTrips = (name: string): boolean => {
    const decoded = fileNameToTitle(name);
    if (!validateTitle(decoded).ok) return false;
    try {
      return titleToFileName(decoded) === name;
    } catch {
      return false;
    }
  };

  const pageExists = (target: string): boolean => {
    if (pagePaths.has(target)) return true;
    const candidates = new Set<string>();
    try {
      candidates.add(titleToFileName(target));
      candidates.add(titleToFileName(fileNameToTitle(target)));
    } catch {
      return false;
    }
    for (const candidate of candidates) if (pagePaths.has(candidate)) return true;
    return false;
  };

  // Rule 1: bad-naming (error). Every page file and page folder must round-trip.
  const checkedFolders = new Set<string>();
  for (const p of sorted) {
    if (!nameRoundTrips(baseOf(p))) {
      add(
        "bad-naming",
        "error",
        p,
        "File name does not round-trip through the title codec",
        baseOf(p),
      );
    }
    const folder = dirOf(p);
    if (folder !== "" && !checkedFolders.has(folder)) {
      checkedFolders.add(folder);
      if (!nameRoundTrips(baseOf(folder))) {
        add(
          "bad-naming",
          "error",
          p,
          "Folder name does not round-trip through the title codec",
          folder,
        );
      }
    }
  }

  // Rule 2: order-entry-missing-file (warning).
  for (const dir of Object.keys(orders).sort()) {
    for (const name of orders[dir] ?? []) {
      const target = dir === "" ? name : `${dir}/${name}`;
      if (!pagePaths.has(target)) {
        add(
          "order-entry-missing-file",
          "warning",
          dir,
          "Order entry has no matching page file",
          target,
        );
      }
    }
  }

  // Rule 3: orphan-page (warning).
  for (const p of sorted) {
    if (!(orders[dirOf(p)] ?? []).includes(baseOf(p))) {
      add("orphan-page", "warning", p, "Page is not listed in the .order of its folder");
    }
  }

  // Rule: bad-front-matter (warning). Unknown or malformed front matter fields (M24).
  for (const p of sorted) {
    const { raw } = extractFrontMatter(pages[p]!);
    if (raw === null) continue;
    let doc: unknown;
    try {
      doc = yaml.parse(raw);
    } catch {
      add("bad-front-matter", "warning", p, "Front matter is not valid YAML");
      continue;
    }
    if (doc === null) continue;
    if (typeof doc !== "object" || Array.isArray(doc)) {
      add("bad-front-matter", "warning", p, "Front matter must be a key/value mapping");
      continue;
    }
    for (const issue of validateFrontMatter(doc as Record<string, unknown>)) {
      add("bad-front-matter", "warning", p, issue.message, issue.field);
    }
  }
  // Rules 4 and 5: broken-link and missing-attachment (errors).
  const referencedAttachments = new Set<string>();
  for (const p of sorted) {
    const dir = dirOf(p);
    const seen = new Set<string>();
    for (const link of extractLinks(pages[p]!)) {
      const key = `${link.kind}|${link.href}`;
      if (seen.has(key)) continue;
      seen.add(key);
      if (link.kind === "attachment") {
        const file = `.attachments/${link.href.replace(SIZE_SPEC, "").replace(/^\/?\.attachments\//, "")}`;
        if (attachments.has(file)) referencedAttachments.add(file);
        else
          add(
            "missing-attachment",
            "error",
            p,
            "Attachment does not exist in .attachments/",
            link.href,
          );
      } else if (link.kind === "pageId") {
        const m = link.href.match(/[?&]pageId=(\d+)/);
        if (m === null) {
          add(
            "broken-link",
            "error",
            p,
            "pageId link does not contain a numeric pageId",
            link.href,
          );
          continue;
        }
        const id = m[1]!;
        const mapped = redirects[id];
        if (mapped === undefined) {
          add("broken-link", "error", p, "pageId is not present in redirects.json", id);
          continue;
        }
        const target = resolveRefPath(mapped);
        if (target !== null && !pageExists(target)) {
          add("broken-link", "error", p, "pageId maps to a missing page", mapped);
        }
      } else {
        const target = resolveWikiTarget(link.href, dir);
        if (target === null) continue;
        if (target.startsWith(".attachments/")) {
          const clean = target.replace(SIZE_SPEC, "");
          if (attachments.has(clean)) referencedAttachments.add(clean);
          else
            add(
              "missing-attachment",
              "error",
              p,
              "Relative link points to a missing attachment",
              link.href,
            );
        } else if (!pageExists(target)) {
          add("broken-link", "error", p, "Link does not resolve to an existing page", link.href);
        }
      }
    }
  }

  // Rule 6: orphan-attachment (warning).
  for (const file of [...attachments].sort()) {
    if (!referencedAttachments.has(file)) {
      add("orphan-attachment", "warning", file, "Attachment is not referenced by any page", file);
    }
  }

  issues.sort(compareIssues);
  return {
    issues,
    errors: issues.filter((i) => i.severity === "error").length,
    warnings: issues.filter((i) => i.severity === "warning").length,
  };
}

function compareIssues(a: LintIssue, b: LintIssue): number {
  if (a.path !== b.path) return a.path < b.path ? -1 : 1;
  if (a.rule !== b.rule) return a.rule < b.rule ? -1 : 1;
  return 0;
}
