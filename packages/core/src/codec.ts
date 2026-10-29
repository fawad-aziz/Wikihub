import { invalidTitle } from "./errors.js";

/**
 * Title <-> filename codec for the ADO provisioned-wiki layout (PRD section 4, rule 3).
 *
 * Encoding table, verified against fixtures/sample-wiki:
 *   " "  -> "-"      Setup-Guide.md          is the page "Setup Guide"
 *   "-"  -> "%2D"    CI-%2D-Pipeline.md      is the page "CI - Pipeline"
 *   ":"  -> "%3A"    Vacation%3A-Policy.md   is the page "Vacation: Policy"
 *   "&"  -> "%26"    Tips-%26-Tricks.md      is the page "Tips & Tricks"
 *   "<"  -> "%3C"    (percent-encoded)
 *   ">"  -> "%3E"    (percent-encoded)
 *   "*"  -> "%2A"    (percent-encoded)
 *   "?"  -> "%3F"    (percent-encoded)
 *   "|"  -> "%7C"    (percent-encoded)
 *   """ -> "%22"    (percent-encoded)
 *   "#"  -> "%23"    (percent-encoded, keeps links fragment-safe)
 *   "%"  -> "%25"    (escaped so decode(encode(t)) === t always holds)
 *   any other character, including unicode, is kept verbatim.
 *
 * Rejected titles (invalid_title, with reason):
 *   empty, longer than MAX_TITLE_LENGTH, path separators "/" or "\",
 *   control characters U+0000-U+001F, leading or trailing dot,
 *   reserved names (.order, .attachments, redirects.json, wikihub.config.json).
 */

export const MAX_TITLE_LENGTH = 200;

const ENCODE: Record<string, string> = {
  " ": "-",
  "-": "%2D",
  ":": "%3A",
  "<": "%3C",
  ">": "%3E",
  "*": "%2A",
  "?": "%3F",
  "|": "%7C",
  '"': "%22",
  "#": "%23",
  "&": "%26",
  "%": "%25",
};

export const RESERVED_NAMES = new Set([
  ".order",
  ".attachments",
  "redirects.json",
  "wikihub.config.json",
]);

export interface TitleValidation {
  ok: boolean;
  reason?: string;
}

/** Validates a page title; the reason is surfaced on invalid_title errors. */
export function validateTitle(title: string): TitleValidation {
  if (title.length === 0) return { ok: false, reason: "empty" };
  if (title.length > MAX_TITLE_LENGTH) return { ok: false, reason: "too_long" };
  if (title.includes("/") || title.includes("\\")) return { ok: false, reason: "path_separator" };
  for (const ch of title) {
    const code = ch.codePointAt(0);
    if (code !== undefined && code <= 0x1f) return { ok: false, reason: "control_character" };
  }
  if (title.startsWith(".") || title.endsWith(".")) {
    return { ok: false, reason: "leading_or_trailing_dot" };
  }
  if (RESERVED_NAMES.has(title) || RESERVED_NAMES.has(title.toLowerCase())) {
    return { ok: false, reason: "reserved_name" };
  }
  return { ok: true };
}

/** Encodes a page title to its file name without the .md suffix.
 *  Throws invalid_title (with a reason) for titles that cannot be stored. */
export function titleToFileName(title: string): string {
  const check = validateTitle(title);
  if (!check.ok) throw invalidTitle(check.reason ?? "unknown");
  let out = "";
  for (const ch of title) out += ENCODE[ch] ?? ch;
  return out;
}

/** Decodes an encoded file name (without .md) back to a page title.
 *  Percent sequences are decoded first, then remaining "-" become spaces, so
 *  decode(encode(t)) === t for every valid title (PRD rule 5). */
export function fileNameToTitle(name: string): string {
  let out = "";
  let i = 0;
  while (i < name.length) {
    const ch = name[i]!;
    if (
      ch === "%" &&
      i + 3 <= name.length &&
      isHex(name[i + 1] ?? "") &&
      isHex(name[i + 2] ?? "")
    ) {
      out += String.fromCharCode(parseInt(name.slice(i + 1, i + 3), 16));
      i += 3;
    } else {
      out += ch === "-" ? " " : ch;
      i += 1;
    }
  }
  return out;
}

function isHex(c: string): boolean {
  return /^[0-9a-fA-F]$/.test(c);
}
