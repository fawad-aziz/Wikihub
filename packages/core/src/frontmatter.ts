// M24: front matter schema (IA-01) and block manipulation. Pure: no I/O.
import * as yaml from "yaml";

/**
 * Known front matter fields. The five IA-01 template fields plus `title`
 * (every ADO wiki page carries one) and `template` (which template created
 * the page; provenance only).
 */
export const FRONT_MATTER_FIELDS = [
  "title",
  "template",
  "component",
  "apis",
  "depends_on",
  "version",
  "owner",
] as const;

export type FrontMatterField = (typeof FRONT_MATTER_FIELDS)[number];

const SCALAR_FIELDS: ReadonlySet<string> = new Set([
  "title",
  "template",
  "component",
  "version",
  "owner",
]);
const LIST_FIELDS: ReadonlySet<string> = new Set(["apis", "depends_on"]);

/** A leading `---` block: the raw text between the delimiters and the body. */
export interface FrontMatterExtract {
  /** Text between the delimiters, or null when the page has no front matter. */
  raw: string | null;
  /** Everything after the closing delimiter line, byte-identical to the source. */
  body: string;
}

/**
 * Splits a page into its front matter block and body. A block exists only if
 * the first line is exactly `---` and a later line is exactly `---`; an
 * unclosed opener (or a `---` anywhere else, e.g. a horizontal rule) leaves
 * the page untouched.
 */
export function extractFrontMatter(source: string): FrontMatterExtract {
  if (!source.startsWith("---")) return { raw: null, body: source };
  let pos = 3;
  if (source[pos] === "\r") pos += 1;
  if (pos >= source.length || source[pos] !== "\n") return { raw: null, body: source };
  pos += 1;
  let i = pos;
  while (i < source.length) {
    if (source.startsWith("---", i)) {
      const j = i + 3;
      if (j === source.length) return { raw: source.slice(pos, i), body: "" };
      if (source[j] === "\n") return { raw: source.slice(pos, i), body: source.slice(j + 1) };
      if (source[j] === "\r" && source[j + 1] === "\n") {
        return { raw: source.slice(pos, i), body: source.slice(j + 2) };
      }
    }
    i = source.indexOf("\n", i);
    if (i === -1) break;
    i += 1;
  }
  return { raw: null, body: source };
}

/** Parses raw front matter text; null for empty, invalid, or non-mapping YAML. */
export function parseFrontMatter(raw: string): Record<string, unknown> | null {
  try {
    const parsed = yaml.parse(raw);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // invalid YAML: treat as no front matter
  }
  return null;
}

/** Serializes a mapping to a full `---` block; "" for null or an empty object. */
export function serializeFrontMatter(fm: Record<string, unknown> | null): string {
  if (fm === null || Object.keys(fm).length === 0) return "";
  return `---\n${yaml.stringify(fm)}---\n`;
}

/**
 * Replaces (or adds/removes) the leading front matter block. The body is
 * always preserved byte-identically, so editing metadata never touches the
 * page text.
 */
export function replaceFrontMatter(source: string, fm: Record<string, unknown> | null): string {
  const { body } = extractFrontMatter(source);
  return `${serializeFrontMatter(fm)}${body}`;
}

/** A schema violation found by `validateFrontMatter`. */
export interface FrontMatterIssue {
  field: string;
  reason: "bad_type" | "unknown_field";
  message: string;
}

/**
 * Validates a parsed front matter object against the IA-01 schema. Every
 * field is optional; an empty (`null`) value counts as absent. Returns
 * warnings only, in deterministic order (known fields in schema order, then
 * unknown fields alphabetically).
 */
export function validateFrontMatter(fm: Record<string, unknown> | null): FrontMatterIssue[] {
  if (fm === null) return [];
  const issues: FrontMatterIssue[] = [];
  for (const field of FRONT_MATTER_FIELDS) {
    if (!(field in fm)) continue;
    const value = fm[field];
    if (value === null || value === undefined) continue;
    if (SCALAR_FIELDS.has(field)) {
      if (typeof value !== "string") {
        issues.push({
          field,
          reason: "bad_type",
          message: `Front matter field "${field}" must be a string`,
        });
      }
    } else if (LIST_FIELDS.has(field)) {
      const ok =
        typeof value === "string" ||
        (Array.isArray(value) && value.every((v) => typeof v === "string"));
      if (!ok) {
        issues.push({
          field,
          reason: "bad_type",
          message: `Front matter field "${field}" must be a string or a list of strings`,
        });
      }
    }
  }
  const unknown = Object.keys(fm)
    .filter((k) => !(FRONT_MATTER_FIELDS as readonly string[]).includes(k))
    .sort();
  for (const field of unknown) {
    issues.push({
      field,
      reason: "unknown_field",
      message: `Unknown front matter field "${field}"`,
    });
  }
  return issues;
}
