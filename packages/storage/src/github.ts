import { conflict, forbidden, notFound, normalizeWikiPath, WikiError } from "@wikihub/core";
import { gitBlobSha } from "./blob.js";
import { mapApiError, type GitClient, type GitTreeEntry } from "./gitclient.js";
import type {
  Author,
  LogEntry,
  ReadResult,
  WikiStore,
  WikiStoreCapabilities,
  WriteChange,
  WriteResult,
} from "./types.js";

export interface GitHubStoreOptions {
  owner: string;
  repo: string;
  /** Branch the wiki lives on. Default "main". */
  branch?: string;
  /** Pre-built client (tests inject the in-memory fake). When omitted an
   *  Octokit client is built lazily from the token found in `env`. */
  client?: GitClient;
  /** Environment for token lookup. Default process.env. */
  env?: NodeJS.ProcessEnv;
}

/**
 * A WikiStore backed by a GitHub repository (M10). A write validates every
 * path, conflicts on a stale baseSha, skips no-op changes (blob SHA
 * comparison), then rebuilds the tree bottom-up (one blob per file, one tree
 * per directory), creates a single commit and advances the branch ref - so
 * multi-file changes are atomic. Reads are cached per commit SHA and
 * dropped via clearCaches() (GitHub webhook, M22).
 */
export class GitHubStore implements WikiStore {
  readonly capabilities: WikiStoreCapabilities = { pr: true };
  readonly owner: string;
  readonly repo: string;
  readonly branch: string;

  private clientInstance: GitClient | null;
  private readonly env: NodeJS.ProcessEnv;
  private readonly blobMaps = new Map<string, Map<string, string>>();
  private readonly contentCache = new Map<string, { content: string; sha: string }>();
  private readonly binaryCache = new Map<string, Uint8Array>();
  private apiCallCount = 0;
  private rateLimitRemaining: number | null = null;

  constructor(options: GitHubStoreOptions) {
    this.owner = options.owner;
    this.repo = options.repo;
    this.branch = options.branch ?? "main";
    this.clientInstance = options.client ?? null;
    this.env = options.env ?? process.env;
  }

  /** Drops all per-SHA read caches (used by the webhook handler, M22). */
  clearCaches(): void {
    this.blobMaps.clear();
    this.contentCache.clear();
    this.binaryCache.clear();
  }

  /** The (lazily built) API client. Public so webhook code can call the
   *  GitHub comment / pull-request-file endpoints directly (M30). */
  async client(): Promise<GitClient> {
    if (this.clientInstance) return this.clientInstance;
    const token = this.env.WIKIHUB_GITHUB_TOKEN ?? this.env.GITHUB_TOKEN;
    if (token === undefined || token === "") {
      throw forbidden("No GitHub token configured. Set GITHUB_TOKEN or WIKIHUB_GITHUB_TOKEN.", {
        reason: "no_token",
      });
    }
    const { Octokit } = await import("@octokit/rest");
    const octokit = new Octokit({ auth: token });
    // Real Octokit types commit.author as optional/nullable (GitHub omits
    // the fields for some commits); normalize at this boundary so the
    // GitClient contract in gitclient.ts stays total.
    const listCommits = (params: {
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
    }> =>
      octokit.repos.listCommits(params).then((res) => ({
        data: res.data.map((commit) => ({
          sha: commit.sha,
          commit: {
            author: {
              name: commit.commit.author?.name ?? "",
              email: commit.commit.author?.email ?? "",
              date: commit.commit.author?.date ?? commit.commit.committer?.date ?? "",
            },
            message: commit.commit.message,
          },
        })),
      }));
    // Real Octokit types are optional/nullable; normalize at this boundary
    // like listCommits so the GitClient contract stays total (M30).
    const listPrFiles = (params: {
      owner: string;
      repo: string;
      number: number;
      per_page?: number;
    }): Promise<{ data: { filename: string; status: string }[] }> =>
      octokit.pulls
        .listFiles({
          owner: params.owner,
          repo: params.repo,
          pull_number: params.number,
          per_page: params.per_page ?? 100,
        })
        .then((res) => ({
          data: res.data.map((file) => ({ filename: file.filename, status: file.status })),
        }));
    const createPrComment = (params: {
      owner: string;
      repo: string;
      issue_number: number;
      body: string;
    }): Promise<{ data: { id: number; html_url: string } }> =>
      octokit.issues.createComment(params).then((res) => ({
        data: { id: res.data.id, html_url: res.data.html_url },
      }));
    const listPrComments = (params: {
      owner: string;
      repo: string;
      issue_number: number;
      per_page?: number;
    }): Promise<{ data: { id: number; body: string }[] }> =>
      octokit.issues.listComments({ ...params, per_page: params.per_page ?? 100 }).then((res) => ({
        data: res.data.map((comment) => ({ id: comment.id, body: comment.body ?? "" })),
      }));
    const updatePrComment = (params: {
      owner: string;
      repo: string;
      comment_id: number;
      body: string;
    }): Promise<{ data: { id: number } }> =>
      octokit.issues.updateComment(params).then((res) => ({ data: { id: res.data.id } }));
    const client: GitClient = {
      repos: { ...octokit.repos, listCommits },
      git: octokit.git,
      pulls: { ...octokit.pulls, listFiles: listPrFiles },
      issues: {
        ...octokit.issues,
        createComment: createPrComment,
        listComments: listPrComments,
        updateComment: updatePrComment,
      },
    };
    this.clientInstance = client;
    return client;
  }

  private async api<T>(fn: (client: GitClient) => Promise<T>): Promise<T> {
    this.apiCallCount += 1;
    const client = await this.client();
    try {
      const data = await fn(client);
      const header = (data as { headers?: Record<string, unknown> }).headers?.[
        "x-ratelimit-remaining"
      ];
      const value =
        typeof header === "string" || typeof header === "number" ? Number(header) : Number.NaN;
      if (Number.isFinite(value)) this.rateLimitRemaining = Math.trunc(value);
      return data;
    } catch (err) {
      throw mapApiError(err);
    }
  }

  /** Total GitHub API calls made by this store instance (M22). */
  apiCalls(): number {
    return this.apiCallCount;
  }

  /** Remaining GitHub API rate-limit budget from the last call, or null (M22). */
  rateLimit(): number | null {
    return this.rateLimitRemaining;
  }

  /** Current HEAD commit SHA of the wiki branch. */
  async head(): Promise<string> {
    const data = await this.api((c) =>
      c.git.getRef({ owner: this.owner, repo: this.repo, ref: `heads/${this.branch}` }),
    );
    return data.data.object.sha;
  }

  /** All tracked file paths at HEAD, wiki-relative, sorted. */
  async listFiles(): Promise<string[]> {
    const map = await this.blobMapAt(await this.head());
    return [...map.keys()].sort();
  }

  private async blobMapAt(ref: string): Promise<Map<string, string>> {
    const cached = this.blobMaps.get(ref);
    if (cached) return cached;
    const map = new Map<string, string>();
    const walk = async (prefix: string): Promise<void> => {
      const data = await this.api((c) =>
        c.repos.getContent({
          owner: this.owner,
          repo: this.repo,
          path: prefix,
          ref,
          per_page: 1000,
        }),
      );
      const entries = data.data;
      if (!Array.isArray(entries)) throw new Error("Expected a directory listing at " + prefix);
      for (const entry of entries) {
        const path = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
        if (entry.type === "dir") await walk(path);
        else if (entry.type === "file") map.set(path, entry.sha);
      }
    };
    await walk("");
    this.blobMaps.set(ref, map);
    return map;
  }

  /** Reads a text file at HEAD; throws not_found when missing. */
  async readFile(path: string): Promise<ReadResult> {
    const ref = await this.head();
    const key = `${ref}:${path}`;
    const cached = this.contentCache.get(key);
    if (cached) return cached;
    const data = await this.api((c) =>
      c.repos.getContent({ owner: this.owner, repo: this.repo, path, ref }),
    );
    const entry = data.data;
    if (Array.isArray(entry)) throw notFound(path);
    const bytes = await this.bytesFor(entry);
    const result = { content: new TextDecoder().decode(bytes), sha: entry.sha };
    this.contentCache.set(key, result);
    return result;
  }

  /** Reads a binary file at HEAD, or null when missing. */
  async readBinary(path: string): Promise<Uint8Array | null> {
    const ref = await this.head();
    const key = `${ref}:${path}`;
    const cached = this.binaryCache.get(key);
    if (cached) return cached;
    let data;
    try {
      data = await this.api((c) =>
        c.repos.getContent({ owner: this.owner, repo: this.repo, path, ref }),
      );
    } catch (err) {
      if (err instanceof WikiError && err.code === "not_found") return null;
      throw err;
    }
    const entry = data.data;
    if (Array.isArray(entry)) return null;
    const bytes = await this.bytesFor(entry);
    this.binaryCache.set(key, bytes);
    return bytes;
  }

  /** Reads a file at a specific commit SHA, or null when missing. */
  async readFileAt(path: string, sha: string): Promise<string | null> {
    let data;
    try {
      data = await this.api((c) =>
        c.repos.getContent({ owner: this.owner, repo: this.repo, path, ref: sha }),
      );
    } catch (err) {
      if (err instanceof WikiError && err.code === "not_found") return null;
      throw err;
    }
    const entry = data.data;
    if (Array.isArray(entry)) return null;
    return new TextDecoder().decode(await this.bytesFor(entry));
  }

  /** Applies an atomic multi-file change; conflicts on a stale baseSha. */
  async writeFiles(change: WriteChange): Promise<WriteResult> {
    for (const path of [
      ...Object.keys(change.writes),
      ...Object.keys(change.binaryWrites ?? {}),
      ...change.deletes,
    ]) {
      normalizeWikiPath(path);
    }
    const head = await this.head();
    if (change.baseSha !== head) throw conflict(change.baseSha, head, { reason: "stale_base" });
    const blobs = await this.blobMapAt(head);
    let changed = false;
    for (const [path, content] of Object.entries(change.writes)) {
      if (blobs.get(path) !== gitBlobSha(content)) changed = true;
    }
    for (const [path, data] of Object.entries(change.binaryWrites ?? {})) {
      if (blobs.get(path) !== gitBlobSha(data)) changed = true;
    }
    for (const path of change.deletes) {
      if (blobs.has(path)) changed = true;
    }
    if (!changed) return { sha: head, commit: null, pr: null };

    const next = new Map<string, string>(blobs);
    for (const [path, content] of Object.entries(change.writes))
      next.set(path, gitBlobSha(content));
    for (const [path, data] of Object.entries(change.binaryWrites ?? {}))
      next.set(path, gitBlobSha(data));
    for (const path of change.deletes) next.delete(path);

    const treeSha = await this.createTreeFor(next);
    const commitSha = (
      await this.api((c) =>
        c.git.createCommit({
          owner: this.owner,
          repo: this.repo,
          message: change.message,
          tree: treeSha,
          parents: [head],
          author: { name: change.author.name, email: change.author.email, date: change.date },
        }),
      )
    ).data.sha;

    let pr: WriteResult["pr"] = null;
    if (change.pr) {
      const branchName = `wikihub/pr-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
      await this.api((c) =>
        c.git.createRef({
          owner: this.owner,
          repo: this.repo,
          ref: `refs/heads/${branchName}`,
          sha: commitSha,
        }),
      );
      const created = await this.api((c) =>
        c.pulls.create({
          owner: this.owner,
          repo: this.repo,
          title: change.message,
          head: branchName,
          base: this.branch,
          body: change.message,
        }),
      );
      pr = { number: created.data.number, url: created.data.html_url, branch: branchName };
    } else {
      await this.api((c) =>
        c.git.updateRef({
          owner: this.owner,
          repo: this.repo,
          ref: `heads/${this.branch}`,
          sha: commitSha,
        }),
      );
    }
    this.clearCaches();
    return { sha: commitSha, commit: commitSha, pr };
  }

  /** Deletes files in a single commit. */
  async deleteFiles(
    paths: string[],
    opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    return this.writeFiles({
      baseSha: opts.baseSha,
      writes: {},
      deletes: paths,
      message: opts.message,
      author: opts.author,
    });
  }

  /** Recent commit history, optionally filtered to a path (no rename follow). */
  async log(opts?: { path?: string; limit?: number }): Promise<LogEntry[]> {
    const data = await this.api((c) =>
      c.repos.listCommits({
        owner: this.owner,
        repo: this.repo,
        sha: this.branch,
        path: opts?.path,
        per_page: opts?.limit ?? 30,
      }),
    );
    return data.data.map((commit) => ({
      sha: commit.sha,
      author: { name: commit.commit.author.name, email: commit.commit.author.email },
      date: commit.commit.author.date,
      message: commit.commit.message,
    }));
  }

  private async bytesFor(entry: {
    content?: string;
    encoding?: string;
    sha: string;
  }): Promise<Uint8Array> {
    if (entry.content !== undefined) {
      return Buffer.from(entry.content, entry.encoding === "utf-8" ? "utf8" : "base64");
    }
    const blob = await this.api((c) =>
      c.git.getBlob({ owner: this.owner, repo: this.repo, file_sha: entry.sha }),
    );
    return Buffer.from(blob.data.content, blob.data.encoding === "utf-8" ? "utf8" : "base64");
  }

  /** Creates a fresh git tree for every directory (bottom-up); returns the root tree SHA. */
  private async createTreeFor(files: Map<string, string>): Promise<string> {
    const entriesByDir = new Map<string, GitTreeEntry[]>();
    const dirs = new Set<string>([""]);
    for (const [path, sha] of files) {
      const slash = path.lastIndexOf("/");
      const dir = slash === -1 ? "" : path.slice(0, slash);
      const name = slash === -1 ? path : path.slice(slash + 1);
      const entries = entriesByDir.get(dir) ?? [];
      entries.push({ path: name, mode: "100644", type: "blob", sha });
      entriesByDir.set(dir, entries);
      let parent = dir;
      while (parent !== "") {
        dirs.add(parent);
        const cut = parent.lastIndexOf("/");
        parent = cut === -1 ? "" : parent.slice(0, cut);
      }
    }
    const depth = (dir: string): number => (dir === "" ? 0 : dir.split("/").length);
    const ordered = [...dirs].sort((a, b) => depth(b) - depth(a));
    const treeShas = new Map<string, string>();
    for (const dir of ordered) {
      const entries = [...(entriesByDir.get(dir) ?? [])];
      const prefix = dir === "" ? "" : `${dir}/`;
      for (const d of dirs) {
        if (d !== dir && d.startsWith(prefix) && !d.slice(prefix.length).includes("/")) {
          entries.push({
            path: d.slice(prefix.length),
            mode: "040000",
            type: "tree",
            sha: treeShas.get(d)!,
          });
        }
      }
      entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
      const created = await this.api((c) =>
        c.git.createTree({ owner: this.owner, repo: this.repo, tree: entries }),
      );
      treeShas.set(dir, created.data.sha);
    }
    return treeShas.get("")!;
  }
}
