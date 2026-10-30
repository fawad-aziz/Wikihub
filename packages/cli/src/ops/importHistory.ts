// M19: reads the Git history of an ADO wiki source repo for the importer
// (IM-05/IM-06). Author mapping uses the source's .mailmap file (IM-06),
// applied in this module: the installed git build (2.56.0.windows.2) does
// not apply the working-tree .mailmap even with `git log --use-mailmap`
// (verified with GIT_TRACE_FSYSCALLS; recorded in docs/progress.md).
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const MAX_BUFFER = 256 * 1024 * 1024;

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    stdio: ["pipe", "pipe", "inherit"],
  });
}

/** A git command with swallowed stderr (for probes that may legitimately fail). */
function gitQuiet(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    maxBuffer: MAX_BUFFER,
    stdio: ["pipe", "pipe", "ignore"],
  });
}

export interface SourceCommit {
  sha: string;
  /** Mailmapped author (per the source's .mailmap, when present). */
  author: { name: string; email: string };
  /** ISO-strict author date. */
  date: string;
  subject: string;
  /** Path -> blob SHA for every file at this commit. */
  files: Map<string, string>;
}

interface MailmapRule {
  name: string | null;
  email: string;
  /** Right side: match name+email when set, email only otherwise. */
  matchName: string | null;
  matchEmail: string;
}

function parseIdentity(raw: string): { name: string | null; email: string | null } {
  const m = raw.match(/^(.*?)\s*<([^<>\s]+)>$/);
  if (m !== null) {
    const name = (m[1] ?? "").trim();
    return { name: name === "" ? null : name, email: m[2] ?? null };
  }
  const bare = raw.trim();
  if (bare.includes("@")) return { name: null, email: bare };
  return { name: bare === "" ? null : bare, email: null };
}

/**
 * Parses one .mailmap line (gitmailmap(5) forms):
 * `New <new@x> Old <old@x>`, `New <new@x> <old@x>`, `New <new@x> old@x`.
 * Returns null for blank lines, comments and lines without a mapping.
 */
function parseMailmapLine(line: string): MailmapRule | null {
  const trimmed = line.trim();
  if (trimmed === "" || trimmed.startsWith("#")) return null;
  const lt = trimmed.indexOf("<");
  const gt = lt === -1 ? -1 : trimmed.indexOf(">", lt);
  if (gt === -1) return null;
  const lhs = parseIdentity(trimmed.slice(0, gt + 1));
  if (lhs.email === null) return null;
  const rhs = parseIdentity(trimmed.slice(gt + 1));
  if (rhs.email === null) return null;
  return { name: lhs.name, email: lhs.email, matchName: rhs.name, matchEmail: rhs.email };
}

/** The source's .mailmap rules (working tree, then HEAD), or none. */
function readMailmapRules(root: string): MailmapRule[] {
  let content: string | null = null;
  const file = join(root, ".mailmap");
  if (existsSync(file)) {
    try {
      content = readFileSync(file, "utf8");
    } catch {
      content = null;
    }
  }
  if (content === null) {
    try {
      content = gitQuiet(root, "show", "HEAD:.mailmap");
    } catch {
      content = null;
    }
  }
  if (content === null) return [];
  const rules: MailmapRule[] = [];
  for (const line of content.split("\n")) {
    const rule = parseMailmapLine(line);
    if (rule !== null) rules.push(rule);
  }
  return rules;
}

/** Maps one identity through the rules (first match wins). */
function applyMailmap(
  rules: MailmapRule[],
  name: string,
  email: string,
): { name: string; email: string } {
  for (const rule of rules) {
    const matches =
      rule.matchName !== null
        ? name === rule.matchName && email === rule.matchEmail
        : email === rule.matchEmail;
    if (matches) return { name: rule.name ?? name, email: rule.email };
  }
  return { name, email };
}

/** All commits oldest-first, with mailmapped authors and full file lists. */
export function readSourceHistory(root: string): SourceCommit[] {
  const rules = readMailmapRules(root);
  const out = git(
    root,
    "log",
    "--reverse",
    "--date=iso-strict",
    "--format=%H%x1f%an%x1f%ae%x1f%ad%x1f%s",
  );
  const commits: SourceCommit[] = [];
  for (const line of out.split("\n")) {
    if (line === "") continue;
    const [sha, name, email, date, subject] = line.split("\x1f");
    if (sha === undefined || sha.length !== 40) continue;
    const author = applyMailmap(rules, name ?? "", email ?? "");
    commits.push({
      sha,
      author,
      date: date ?? "",
      subject: subject ?? "",
      files: listCommitFiles(root, sha),
    });
  }
  return commits;
}

/** Path -> blob SHA for every file in one commit. */
export function listCommitFiles(root: string, sha: string): Map<string, string> {
  const out = git(root, "ls-tree", "-r", "-z", sha);
  const map = new Map<string, string>();
  for (const entry of out.split("\0")) {
    if (entry === "") continue;
    const tab = entry.indexOf("\t");
    if (tab === -1) continue;
    const blob = entry.slice(0, tab).split(" ")[2];
    const file = entry.slice(tab + 1);
    if (blob !== undefined && blob.length === 40) map.set(file, blob);
  }
  return map;
}

/** Raw content of one blob. */
export function readBlob(root: string, blobSha: string): Buffer {
  return execFileSync("git", ["-C", root, "cat-file", "blob", blobSha], {
    maxBuffer: MAX_BUFFER,
  });
}
