/** Stable error codes shared by core, storage, the CLI and the web app. */
export type ErrorCode = "not_found" | "conflict" | "invalid_title" | "forbidden" | "rate_limited";

/** Error with a stable machine-readable code (PRD section 6 CLI contract). */
export class WikiError extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(code: ErrorCode, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = "WikiError";
    this.code = code;
    this.details = details;
  }
}

export function notFound(path: string): WikiError {
  return new WikiError("not_found", `No such path: ${path}`, { path });
}

/** Conflict carries the current SHA so the caller can re-read and retry. */
export function conflict(
  baseSha: string,
  currentSha: string,
  extra: Record<string, unknown> = {},
): WikiError {
  return new WikiError("conflict", "The content changed since it was read; re-read and retry.", {
    baseSha,
    currentSha,
    ...extra,
  });
}

/** invalid_title errors always carry a reason string (M1). */
export function invalidTitle(reason: string): WikiError {
  return new WikiError("invalid_title", `Invalid title: ${reason}`, { reason });
}

export function forbidden(message: string, details: Record<string, unknown> = {}): WikiError {
  return new WikiError("forbidden", message, details);
}

export function rateLimited(retryAfterMs?: number): WikiError {
  return new WikiError("rate_limited", "GitHub API rate limit exceeded", { retryAfterMs });
}
