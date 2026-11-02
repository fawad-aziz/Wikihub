// M22: a WikiStore that keeps serving last-good reads while GitHub is
// unreachable (NF-08) and disables saves until the connection recovers.
// Only transient failures (NetworkStoreError, or any error that is not a
// WikiError) degrade the store; domain errors (not_found, conflict, ...)
// always pass through untouched.
import { forbidden, WikiError } from "@wikihub/core";
import {
  NetworkStoreError,
  type Author,
  type LogEntry,
  type ReadResult,
  type StoreStatus,
  type WikiStore,
  type WikiStoreCapabilities,
  type WriteChange,
  type WriteResult,
} from "@wikihub/storage";
import { logEvent } from "./log";

export class ResilientStore implements WikiStore {
  readonly capabilities: WikiStoreCapabilities;
  private readonly inner: WikiStore;
  private readonly text = new Map<string, ReadResult>();
  private readonly binary = new Map<string, Uint8Array | null>();
  private readonly at = new Map<string, string | null>();
  private files: string[] | null = null;
  private history: LogEntry[] | null = null;
  private lastGoodSha: string | null = null;
  private status: StoreStatus = "live";

  constructor(inner: WikiStore) {
    this.inner = inner;
    this.capabilities = inner.capabilities;
  }

  /** The wrapped store (M30: the webhook needs the GitHubStore for PRs). */
  get innerStore(): WikiStore {
    return this.inner;
  }

  /** True while GitHub is unreachable and the store serves cached reads. */
  get isReadOnly(): boolean {
    return this.status === "degraded";
  }

  storeStatus(): StoreStatus {
    return this.status;
  }

  rateLimit(): number | null {
    return this.inner.rateLimit ? this.inner.rateLimit() : null;
  }

  /** A transient GitHub failure (M10 maps 5xx / no-status responses to it). */
  private isOutage(err: unknown): boolean {
    return err instanceof NetworkStoreError || !(err instanceof WikiError);
  }

  private recover(): void {
    if (this.status !== "live") {
      this.status = "live";
      logEvent("store.recovered");
    }
  }

  private degrade(): void {
    const next: StoreStatus = this.lastGoodSha !== null ? "degraded" : "unavailable";
    if (next === this.status) return;
    this.status = next;
    logEvent(next === "degraded" ? "store.degraded" : "store.unavailable");
  }

  /** Blocks writes while degraded; a successful HEAD probe recovers first. */
  private async guardWrites(): Promise<void> {
    if (this.status !== "degraded") return;
    try {
      this.lastGoodSha = await this.inner.head();
      this.recover();
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      throw forbidden("GitHub is unreachable. Saving is disabled until the connection recovers.", {
        reason: "read_only",
      });
    }
  }

  async head(): Promise<string> {
    try {
      const sha = await this.inner.head();
      this.lastGoodSha = sha;
      this.recover();
      return sha;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      if (this.lastGoodSha === null) throw err;
      return this.lastGoodSha;
    }
  }

  async listFiles(): Promise<string[]> {
    try {
      const files = await this.inner.listFiles();
      this.files = files;
      this.recover();
      return files;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      if (this.files !== null) return this.files;
      throw err;
    }
  }

  async readFile(path: string): Promise<ReadResult> {
    try {
      const result = await this.inner.readFile(path);
      this.text.set(path, result);
      this.recover();
      return result;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      const cached = this.text.get(path);
      if (cached !== undefined) return cached;
      throw err;
    }
  }

  async readBinary(path: string): Promise<Uint8Array | null> {
    try {
      const data = await this.inner.readBinary(path);
      this.binary.set(path, data);
      this.recover();
      return data;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      if (this.binary.has(path)) return this.binary.get(path)!;
      throw err;
    }
  }

  async readFileAt(path: string, sha: string): Promise<string | null> {
    try {
      const content = await this.inner.readFileAt(path, sha);
      this.at.set(`${sha}:${path}`, content);
      this.recover();
      return content;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      const key = `${sha}:${path}`;
      if (this.at.has(key)) return this.at.get(key)!;
      throw err;
    }
  }

  async writeFiles(change: WriteChange): Promise<WriteResult> {
    await this.guardWrites();
    try {
      const result = await this.inner.writeFiles(change);
      this.lastGoodSha = result.sha;
      this.recover();
      return result;
    } catch (err) {
      if (this.isOutage(err)) this.degrade();
      throw err;
    }
  }

  async deleteFiles(
    paths: string[],
    opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    await this.guardWrites();
    try {
      const result = await this.inner.deleteFiles(paths, opts);
      this.lastGoodSha = result.sha;
      this.recover();
      return result;
    } catch (err) {
      if (this.isOutage(err)) this.degrade();
      throw err;
    }
  }

  async log(opts?: { path?: string; limit?: number }): Promise<LogEntry[]> {
    try {
      const entries = await this.inner.log(opts);
      this.history = entries;
      this.recover();
      return entries;
    } catch (err) {
      if (!this.isOutage(err)) throw err;
      this.degrade();
      if (this.history !== null) return this.history;
      throw err;
    }
  }

  /** Drops the inner store's per-SHA caches. This wrapper's own snapshot is
   *  kept on purpose: it is the outage fallback, not a GitHub-side cache. */
  clearCaches(): void {
    this.inner.clearCaches?.();
  }
}
