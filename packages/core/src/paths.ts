import { forbidden } from "./errors.js";

/**
 * Normalizes a wiki-relative path, rejecting anything that could escape the
 * wiki root (PRD NF-03). Throws a `forbidden` WikiError whose
 * `details.reason` is one of: empty_path, backslash, absolute_path,
 * path_traversal, git_path. Collapses `.` and empty segments.
 */
export function normalizeWikiPath(input: string): string {
  if (input.length === 0) throw forbidden("Empty path", { reason: "empty_path" });
  if (input.includes("\\"))
    throw forbidden("Backslashes are not allowed in wiki paths", { reason: "backslash" });
  if (input.startsWith("/") || /^[a-zA-Z]:/.test(input)) {
    throw forbidden("Absolute paths are not allowed", { reason: "absolute_path" });
  }
  const out: string[] = [];
  for (const seg of input.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..")
      throw forbidden("Path traversal is not allowed", { reason: "path_traversal" });
    if (seg === ".git") throw forbidden(".git is not accessible", { reason: "git_path" });
    out.push(seg);
  }
  if (out.length === 0) throw forbidden("Empty path", { reason: "empty_path" });
  return out.join("/");
}
