import { conflict, forbidden, notFound, rateLimited } from "@wikihub/core";

/** One entry of a git tree (blob = file, tree = directory). */
export interface GitTreeEntry {
  path: string;
  mode: "100644" | "100755" | "040000" | "160000" | "120000";
  type: "blob" | "tree";
  sha: string;
}

/**
 * Minimal structural subset of an Octokit-like REST client (M10). The real
 * @octokit/rest Octokit satisfies this interface; tests inject an in-memory
 * fake so the whole store can be exercised without network access.
 */
export interface GitClient {
  repos: {
    /** GET /repos/{owner}/{repo}/contents/{path}: a list of directory
     *  entries when the path is a directory (or "" for the root), a single
     *  file object when it is a file. */
    getContent(params: {
      owner: string;
      repo: string;
      path: string;
      ref?: string;
      per_page?: number;
    }): Promise<{
      data:
        | Array<{ type: string; name: string; path: string; sha: string }>
        | {
            type: string;
            name: string;
            path: string;
            sha: string;
            content?: string;
            encoding?: string;
          };
    }>;
    listCommits(params: {
      owner: string;
      repo: string;
      sha?: string;
      path?: string;
      per_page?: number;
    }): Promise<{
      data: Array<{
        sha: string;
        commit: { author: { name: string; email: string; date: string }; message: string };
      }>;
    }>;
  };
  git: {
    getRef(params: {
      owner: string;
      repo: string;
      ref: string;
    }): Promise<{ data: { object: { sha: string; type: string } } }>;
    createRef(params: {
      owner: string;
      repo: string;
      ref: string;
      sha: string;
    }): Promise<{ data: { object: { sha: string } } }>;
    createTree(params: {
      owner: string;
      repo: string;
      tree: GitTreeEntry[];
    }): Promise<{ data: { sha: string } }>;
    createCommit(params: {
      owner: string;
      repo: string;
      message: string;
      tree: string;
      parents: string[];
      author: { name: string; email: string; date?: string };
    }): Promise<{ data: { sha: string } }>;
    updateRef(params: {
      owner: string;
      repo: string;
      ref: string;
      sha: string;
      force?: boolean;
    }): Promise<{ data: unknown }>;
    getBlob(params: {
      owner: string;
      repo: string;
      file_sha: string;
    }): Promise<{ data: { content: string; encoding: string } }>;
  };
  pulls: {
    create(params: {
      owner: string;
      repo: string;
      title: string;
      head: string;
      base: string;
      body?: string;
    }): Promise<{
      data: { number: number; html_url: string };
    }>;
    /** GET /repos/{owner}/{repo}/pulls/{number}/files: the files a
     *  pull request changed (M30). */
    listFiles(params: {
      owner: string;
      repo: string;
      number: number;
      per_page?: number;
    }): Promise<{ data: Array<{ filename: string; status: string }> }>;
  };
  /** Issue / pull request comments (M30: the impact comment). */
  issues: {
    createComment(params: {
      owner: string;
      repo: string;
      issue_number: number;
      body: string;
    }): Promise<{ data: { id: number; html_url: string } }>;
    listComments(params: {
      owner: string;
      repo: string;
      issue_number: number;
      per_page?: number;
    }): Promise<{ data: Array<{ id: number; body: string }> }>;
    updateComment(params: {
      owner: string;
      repo: string;
      issue_number: number;
      comment_id: number;
      body: string;
    }): Promise<{ data: { id: number } }>;
  };
}

/**
 * Thrown when the GitHub API is unreachable or answers with a 5xx (a
 * transient failure). The web app's ResilientStore (M22) catches it to keep
 * serving last-good reads; every other failure maps to a WikiError below.
 */
export class NetworkStoreError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NetworkStoreError";
  }
}

interface ApiErrorLike {
  status?: unknown;
  message?: string;
  response?: { headers?: Record<string, unknown> };
}

function headerString(
  headers: Record<string, unknown> | undefined,
  name: string,
): string | undefined {
  if (headers === undefined) return undefined;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === name) {
      const value = headers[key];
      if (value === undefined) return undefined;
      return typeof value === "string" ? value : String(value);
    }
  }
  return undefined;
}

function retryAfterMsOf(err: ApiErrorLike): number | undefined {
  const reset = headerString(err.response?.headers, "x-ratelimit-reset");
  const seconds = reset === undefined ? Number.NaN : Number(reset);
  if (!Number.isFinite(seconds) || seconds <= 0) return undefined;
  return Math.max(0, Math.round(seconds * 1000 - Date.now()));
}

function isRateLimited(err: ApiErrorLike): boolean {
  if (headerString(err.response?.headers, "x-ratelimit-remaining") === "0") return true;
  return /rate limit/i.test(err.message ?? "");
}

/**
 * Maps a GitHub API error to a stable error (M10):
 * 404 -> not_found; 409 -> conflict; 403/429 -> rate_limited when the
 * response carries rate-limit signals, else forbidden; 422 -> forbidden;
 * 5xx or no status -> NetworkStoreError (transient).
 */
export function mapApiError(err: unknown): never {
  const e = (err ?? {}) as ApiErrorLike;
  const message =
    typeof e.message === "string" && e.message.length > 0 ? e.message : "GitHub API error";
  if (typeof e.status !== "number")
    throw new NetworkStoreError(`GitHub API unreachable: ${message}`);
  if (e.status === 404) throw notFound(message);
  if (e.status === 409) throw conflict("", "", { reason: "api_conflict", message });
  if (e.status === 403 || e.status === 429) {
    if (isRateLimited(e)) throw rateLimited(retryAfterMsOf(e));
    throw forbidden(message, { status: e.status });
  }
  if (e.status === 422) throw forbidden(message, { status: 422 });
  if (e.status >= 500) throw new NetworkStoreError(`GitHub API error ${e.status}: ${message}`);
  throw forbidden(message, { status: e.status });
}
