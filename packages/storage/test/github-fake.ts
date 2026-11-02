import { createHash } from "node:crypto";
import type { Author, WikiStore } from "../src/types.js";
import { gitBlobSha } from "../src/blob.js";
import { GitHubStore } from "../src/github.js";
import type { GitClient, GitTreeEntry } from "../src/gitclient.js";

/** An Error shaped like an Octokit API error (numeric status, optional headers). */
export interface FakeApiError extends Error {
  status: number;
  response?: { headers?: Record<string, string> };
}

export function apiError(
  status: number,
  message: string,
  headers?: Record<string, string>,
): FakeApiError {
  const err = new Error(message) as FakeApiError;
  err.status = status;
  if (headers) err.response = { headers };
  return err;
}

interface FakeFile {
  sha: string;
  content: string;
}

interface FakeCommit {
  sha: string;
  parent: string | null;
  author: Author;
  date: string;
  message: string;
  snapshot: Map<string, FakeFile>;
}

/**
 * In-memory GitClient (M10 tests). Tracks a commit chain with full file
 * snapshots so getContent/listCommits behave like GitHub. Blob
 * contents are registered via putBlob() under their real git blob SHA; the
 * test wrapper primes them before each store write (the store itself only
 * ever passes blob SHAs to the API, exactly like the real client would).
 */
export class FakeGitHubClient implements GitClient {
  private readonly commits: FakeCommit[] = [];
  private readonly branches = new Map<string, string>();
  private readonly blobs = new Map<string, string>();
  private readonly trees = new Map<string, GitTreeEntry[]>();
  private counter = 0;
  /** When set, the next API call throws this error. */
  failNext: Error | null = null;
  /** pulls.create calls, in order. */
  readonly pullsCreated: Array<{ title: string; head: string; base: string }> = [];
  /** Issue/PR comments, in creation order (M30). */
  readonly comments: Array<{ id: number; number: number; body: string }> = [];
  /** Changed files per pull request number, seeded by openPr (M30). */
  readonly prFiles = new Map<number, string[]>();
  /** Marks pull request `number` as touching `files`. */
  openPr(number: number, files: string[]): void {
    this.prFiles.set(number, files);
  }

  private sha(label: string): string {
    this.counter += 1;
    return createHash("sha1").update(`fake:${this.counter}:${label}`).digest("hex");
  }

  /** Registers blob content under its real git blob SHA and returns it.
   *  Blob contents are stored as base64 so binary uploads round-trip exactly. */
  putBlob(content: string | Uint8Array): string {
    const bytes = typeof content === "string" ? new TextEncoder().encode(content) : content;
    const sha = gitBlobSha(bytes);
    this.blobs.set(sha, Buffer.from(bytes).toString("base64"));
    return sha;
  }

  /** Seeds the default branch (heads/main) with the given files. */
  seed(files: Record<string, string>, message: string, author: Author): string {
    const snapshot = new Map<string, FakeFile>();
    for (const [path, content] of Object.entries(files)) {
      const bytes = new TextEncoder().encode(content);
      // Snapshot content is stored as base64 (see putBlob).
      snapshot.set(path, {
        sha: this.putBlob(bytes),
        content: Buffer.from(bytes).toString("base64"),
      });
    }
    const commit: FakeCommit = {
      sha: this.sha(`commit:${message}`),
      parent: null,
      author,
      date: new Date().toISOString(),
      message,
      snapshot,
    };
    this.commits.push(commit);
    this.branches.set("heads/main", commit.sha);
    return commit.sha;
  }

  get commitCount(): number {
    return this.commits.length;
  }

  private check(): void {
    if (this.failNext !== null) {
      const err = this.failNext;
      this.failNext = null;
      throw err;
    }
  }

  private snapshotAt(ref: string): Map<string, FakeFile> {
    const commit = this.commits.find((c) => c.sha === ref);
    if (commit === undefined) throw apiError(404, `Not Found: ref ${ref}`);
    return commit.snapshot;
  }

  private chainFrom(ref: string): FakeCommit[] {
    const out: FakeCommit[] = [];
    let current: string | null = ref;
    while (current !== null) {
      const commit = this.commits.find((c) => c.sha === current);
      if (commit === undefined) throw apiError(404, `Not Found: ref ${current}`);
      out.push(commit);
      current = commit.parent;
    }
    return out;
  }

  repos = {
    getContent: async (params: {
      owner: string;
      repo: string;
      path?: string;
      ref?: string;
      per_page?: number;
    }) => {
      this.check();
      const ref = params.ref ?? this.branches.get("heads/main")!;
      const snapshot = this.snapshotAt(ref);
      const rawPath = (params.path ?? "").replace(/\/+$/, "");
      const prefix = rawPath === "" ? "" : `${rawPath.replace(/\/+$/, "")}/`;
      const entries: Array<{ type: string; name: string; path: string; sha: string }> = [];
      const seenDirs = new Set<string>();
      for (const filePath of [...snapshot.keys()].sort()) {
        if (!filePath.startsWith(prefix)) continue;
        const rest = filePath.slice(prefix.length);
        const slash = rest.indexOf("/");
        const name = slash === -1 ? rest : rest.slice(0, slash);
        if (slash === -1) {
          entries.push({ type: "file", name, path: filePath, sha: snapshot.get(filePath)!.sha });
        } else if (!seenDirs.has(name)) {
          seenDirs.add(name);
          entries.push({
            type: "dir",
            name,
            path: `${prefix}${name}`,
            sha: this.sha(`dir:${prefix}${name}`),
          });
        }
      }
      const file = rawPath === "" ? undefined : snapshot.get(rawPath);
      if (file !== undefined) {
        return {
          data: {
            type: "file",
            name: rawPath.split("/").pop()!,
            path: rawPath,
            // Snapshot content is stored as base64 (see putBlob).
            content: file.content,
            encoding: "base64",
            sha: file.sha,
          },
        };
      }
      return { data: entries };
    },

    listCommits: async (params: {
      owner: string;
      repo: string;
      sha?: string;
      path?: string;
      per_page?: number;
    }) => {
      this.check();
      // `sha` may be a branch name or a commit SHA (GitHub API).
      const requested = params.sha ?? "main";
      const ref = this.branches.get(`heads/${requested}`) ?? requested;
      let chain = this.chainFrom(ref);
      if (params.path !== undefined) {
        const path = params.path;
        chain = chain.filter((commit) => {
          const now = commit.snapshot.get(path)?.sha;
          const parent =
            commit.parent !== null ? this.commits.find((c) => c.sha === commit.parent) : undefined;
          const before = parent?.snapshot.get(path)?.sha;
          return now !== before;
        });
      }
      return {
        data: chain.slice(0, params.per_page ?? 30).map((commit) => ({
          sha: commit.sha,
          commit: {
            author: { name: commit.author.name, email: commit.author.email, date: commit.date },
            message: commit.message,
          },
        })),
      };
    },
  };

  git = {
    getRef: async (params: { owner: string; repo: string; ref: string }) => {
      this.check();
      const sha = this.branches.get(params.ref);
      if (sha === undefined) throw apiError(404, `Ref ${params.ref} not found`);
      return { data: { object: { sha, type: "commit" }, ref: params.ref } };
    },

    createRef: async (params: { owner: string; repo: string; ref: string; sha: string }) => {
      this.check();
      if (this.branches.has(params.ref))
        throw apiError(422, `Reference ${params.ref} already exists`);
      this.branches.set(params.ref, params.sha);
      return { data: { ref: params.ref, object: { sha: params.sha, type: "commit" } } };
    },

    createTree: async (params: { owner: string; repo: string; tree: GitTreeEntry[] }) => {
      this.check();
      const sha = this.sha(`tree:${JSON.stringify(params.tree)}`);
      this.trees.set(sha, params.tree);
      return { data: { sha } };
    },

    createCommit: async (params: {
      owner: string;
      repo: string;
      message: string;
      tree: string;
      parents: string[];
      author: { name: string; email: string; date?: string };
    }) => {
      this.check();
      const parent = params.parents[0] ?? null;
      // A commit's tree is the complete new state (GitHub semantics), so
      // files absent from the tree are deleted; start from an empty snapshot.
      const snapshot = new Map<string, FakeFile>();
      const apply = (entries: GitTreeEntry[], prefix: string): void => {
        for (const entry of entries) {
          const path = prefix === "" ? entry.path : `${prefix}/${entry.path}`;
          if (entry.type === "blob")
            snapshot.set(path, { sha: entry.sha, content: this.blobs.get(entry.sha) ?? "" });
          else if (entry.type === "tree") apply(this.trees.get(entry.sha) ?? [], path);
        }
      };
      apply(this.trees.get(params.tree) ?? [], "");
      const commit: FakeCommit = {
        sha: this.sha(`commit:${params.message}:${params.tree}`),
        parent,
        author: params.author,
        date: params.author.date ?? new Date().toISOString(),
        message: params.message,
        snapshot,
      };
      this.commits.push(commit);
      return { data: { sha: commit.sha } };
    },

    updateRef: async (params: {
      owner: string;
      repo: string;
      ref: string;
      sha: string;
      force?: boolean;
    }) => {
      this.check();
      if (!this.branches.has(params.ref) && params.force !== true)
        throw apiError(404, `Ref ${params.ref} not found`);
      this.branches.set(params.ref, params.sha);
      return { data: { ref: params.ref, object: { sha: params.sha, type: "commit" } } };
    },

    getBlob: async (params: { owner: string; repo: string; file_sha: string }) => {
      this.check();
      const content = this.blobs.get(params.file_sha);
      if (content === undefined) throw apiError(404, "Blob not found");
      return {
        data: {
          content,
          encoding: "base64",
          size: Math.ceil((content.length * 3) / 4),
        },
      };
    },
  };

  pulls = {
    create: async (params: {
      owner: string;
      repo: string;
      title: string;
      head: string;
      base: string;
      body?: string;
    }) => {
      this.check();
      this.pullsCreated.push({ title: params.title, head: params.head, base: params.base });
      const number = this.pullsCreated.length;
      return { data: { number, html_url: `https://github.com/octo/wiki/pull/${number}` } };
    },
    listFiles: async (params: {
      owner: string;
      repo: string;
      number: number;
      per_page?: number;
    }) => {
      this.check();
      const files = this.prFiles.get(params.number) ?? [];
      return {
        data: files.map((filename) => ({ filename, status: "modified" })),
      };
    },
  };

  issues = {
    createComment: async (params: {
      owner: string;
      repo: string;
      issue_number: number;
      body: string;
    }) => {
      this.check();
      const id = this.comments.length + 1;
      this.comments.push({ id, number: params.issue_number, body: params.body });
      return {
        data: {
          id,
          html_url: `https://github.com/octo/wiki/issues/${params.issue_number}#issuecomment-${id}`,
        },
      };
    },
    listComments: async (params: {
      owner: string;
      repo: string;
      issue_number: number;
      per_page?: number;
    }) => {
      this.check();
      return {
        data: this.comments
          .filter((comment) => comment.number === params.issue_number)
          .map((comment) => ({ id: comment.id, body: comment.body })),
      };
    },
    updateComment: async (params: {
      owner: string;
      repo: string;
      issue_number: number;
      comment_id: number;
      body: string;
    }) => {
      this.check();
      const comment = this.comments.find((c) => c.id === params.comment_id);
      if (comment === undefined) throw apiError(404, "Comment not found");
      comment.body = params.body;
      return { data: { id: comment.id } };
    },
  };
}

/**
 * A GitHubStore wired to a fresh FakeGitHubClient. A thin wrapper primes the
 * blob contents before every write so the fake can rebuild snapshots.
 */
export function makeFakeStore(seedFiles: Record<string, string>): {
  store: WikiStore;
  fake: FakeGitHubClient;
} {
  const fake = new FakeGitHubClient();
  fake.seed(seedFiles, "Seed wiki", { name: "Seed", email: "seed@x.io" });
  const real = new GitHubStore({ owner: "octo", repo: "wiki", client: fake });
  const store: WikiStore = {
    capabilities: real.capabilities,
    head: () => real.head(),
    listFiles: () => real.listFiles(),
    readFile: (path) => real.readFile(path),
    readBinary: (path) => real.readBinary(path),
    readFileAt: (path, sha) => real.readFileAt(path, sha),
    writeFiles: async (change) => {
      for (const content of Object.values(change.writes)) fake.putBlob(content);
      for (const data of Object.values(change.binaryWrites ?? {})) fake.putBlob(data);
      return real.writeFiles(change);
    },
    deleteFiles: (paths, opts) => real.deleteFiles(paths, opts),
    log: (opts) => real.log(opts),
    clearCaches: () => real.clearCaches(),
  };
  return { store, fake };
}
