/**
 * WikiStore interface (PRD section 3 design rules). A store reads and writes a
 * wiki stored as a Git repo. Implementations: LocalFsStore (M4), GitHubStore
 * (M10). All path arguments are wiki-relative without the `.md`-less form the
 * caller already normalized, except where noted.
 */

export interface Author {
  name: string;
  email: string;
}

export interface ReadResult {
  content: string;
  /** Git blob SHA-1 of the file at HEAD. */
  sha: string;
}

export interface WriteChange {
  /** HEAD SHA the change was based on; a mismatch raises a conflict. */
  baseSha: string;
  /** Map of wiki-relative path -> full file content to create/update. */
  writes: Record<string, string>;
  /** Map of wiki-relative path -> binary file content to create/update. */
  binaryWrites?: Record<string, Uint8Array>;
  /** Wiki-relative paths to delete. */
  deletes: string[];
  message: string;
  author: Author;
  /** Optional ISO date for the commit (replay). */
  date?: string;
  /** Request a pull request instead of a direct commit. */
  pr?: boolean;
}

export interface WriteResult {
  /** New HEAD SHA (equals baseSha for a no-op). */
  sha: string;
  /** Commit SHA, or null when the change was a no-op. */
  commit: string | null;
  /** PR details when `pr` was requested, else null. */
  pr: { number: number; url: string; branch: string } | null;
}

export interface LogEntry {
  sha: string;
  author: Author;
  /** ISO author date. */
  date: string;
  message: string;
}

/** Connectivity state reported by stores that track it (M22). */
export type StoreStatus = "live" | "degraded" | "unavailable";

export interface WikiStoreCapabilities {
  pr: boolean;
}

export interface WikiStore {
  capabilities: WikiStoreCapabilities;
  /** Current HEAD commit SHA ("" when the repo has no commits). */
  head(): Promise<string>;
  /** All tracked file paths at HEAD, wiki-relative. */
  listFiles(): Promise<string[]>;
  /** Reads a text file at HEAD; throws not_found when missing. */
  readFile(path: string): Promise<ReadResult>;
  /** Reads a binary file at HEAD, or null when missing. */
  readBinary(path: string): Promise<Uint8Array | null>;
  /** Reads a file at a specific commit SHA, or null when missing. */
  readFileAt(path: string, sha: string): Promise<string | null>;
  /** Applies an atomic multi-file change; conflicts on a stale baseSha. */
  writeFiles(change: WriteChange): Promise<WriteResult>;
  /** Deletes files in a single commit. */
  deleteFiles(
    paths: string[],
    opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult>;
  /** Recent commit history, optionally filtered to a path. */
  log(opts?: { path?: string; limit?: number }): Promise<LogEntry[]>;
  /** Drops any in-memory caches (used by the web resilient store and webhooks). */
  clearCaches?(): void;
  /** Current connectivity state (M22); absent when the store tracks none. */
  storeStatus?(): StoreStatus;
  /** Remaining GitHub API rate-limit budget, or null when unknown (M22). */
  rateLimit?(): number | null;
}
