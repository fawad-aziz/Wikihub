// M18: pure scanners for the `wikihub import ado` report (PRD section 7).
// Each scanner takes an in-memory file snapshot; no I/O.

export interface CaseCollision {
  /** Lower-cased path shared by the group. */
  lower: string;
  /** The distinct spellings, sorted. */
  paths: string[];
}

export interface OverLongPath {
  path: string;
  length: number;
  limit: number;
}

export interface UnsupportedSyntax {
  /** Page path without `.md`. */
  path: string;
  line: number;
  /** The offending source line, trimmed. */
  syntax: string;
}

export interface SecretFinding {
  /** Page path without `.md`. */
  path: string;
  line: number;
  /** Name of the built-in pattern that matched. */
  pattern: string;
  /** Masked match (first four characters plus ***). */
  match: string;
}

/** Built-in secret patterns (IM-04); no external binary is required. */
export const SECRET_PATTERNS: Array<{ name: string; regex: RegExp }> = [
  { name: "github-pat", regex: /\bghp_[A-Za-z0-9]{36}\b/ },
  { name: "github-fine-grained-pat", regex: /\bgithub_pat_[A-Za-z0-9_-]{22,}\b/ },
  { name: "aws-access-key-id", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: "slack-token", regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
];

/** Opening lines of ADO wiki syntax blocks the Wikihub renderer does not support. */
const SYNTAX_BLOCKS: Array<{ name: string; regex: RegExp }> = [
  { name: "toc", regex: /^\s*\{toc\}\s*$/ },
  { name: "code", regex: /^\s*\{code\b[^{}]*=\S/ },
  { name: "syntax", regex: /^\s*\{syntax\b[^{}]*=\S/ },
  { name: "include", regex: /^\s*\{include\b[^{}]*=\S/ },
  { name: "mention", regex: /^\s*\{(?:user|group|tag|label)\b[^{}]*\}\s*$/ },
];

/** Groups file paths that collide when case is ignored (case-insensitive filesystems). */
export function caseCollisions(paths: string[]): CaseCollision[] {
  const byLower = new Map<string, Set<string>>();
  for (const p of paths) {
    const lower = p.toLowerCase();
    const set = byLower.get(lower) ?? new Set<string>();
    set.add(p);
    byLower.set(lower, set);
  }
  const out: CaseCollision[] = [];
  for (const [lower, set] of byLower) {
    if (set.size > 1) out.push({ lower, paths: [...set].sort() });
  }
  return out.sort((a, b) => (a.lower < b.lower ? -1 : a.lower > b.lower ? 1 : 0));
}

/** Flags paths whose length is beyond the limit. */
export function overLongPaths(paths: string[], limit: number): OverLongPath[] {
  return paths
    .filter((p) => p.length > limit)
    .map((p) => ({ path: p, length: p.length, limit }))
    .sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** Returns the leading fence character (backtick or tilde) of a line, if any. */
function fenceChar(line: string): string | null {
  const m = line.match(/^\s*(`{3,}|~{3,})/);
  return m ? (m[1] as string).charAt(0) : null;
}

/** Finds ADO syntax blocks the renderer does not support (fenced code skipped). */
export function findUnsupportedSyntax(pages: Record<string, string>): UnsupportedSyntax[] {
  const out: UnsupportedSyntax[] = [];
  for (const path of Object.keys(pages).sort()) {
    let fence: string | null = null;
    const lines = pages[path]!.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const ch = fenceChar(line);
      if (ch !== null) {
        if (fence === null) fence = ch;
        else if (fence === ch) fence = null;
        continue;
      }
      if (fence !== null) continue;
      for (const block of SYNTAX_BLOCKS) {
        if (block.regex.test(line)) {
          out.push({ path, line: i + 1, syntax: line.trim() });
          break;
        }
      }
    }
  }
  return out;
}

/** Masks a secret for the report (first four characters plus ***). */
export function maskSecret(value: string): string {
  return value.slice(0, 4) + "***";
}

/** Scans page contents against the built-in secret patterns (IM-04). */
export function secretScan(pages: Record<string, string>): SecretFinding[] {
  const out: SecretFinding[] = [];
  for (const path of Object.keys(pages).sort()) {
    const lines = pages[path]!.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      for (const { name, regex } of SECRET_PATTERNS) {
        const m = line.match(regex);
        if (m !== null) out.push({ path, line: i + 1, pattern: name, match: maskSecret(m[0]) });
      }
    }
  }
  return out;
}
