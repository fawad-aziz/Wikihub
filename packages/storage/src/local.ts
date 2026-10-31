import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync, readFileSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { conflict, normalizeWikiPath, notFound } from "@wikihub/core";
import type { Author, LogEntry, ReadResult, WriteChange, WriteResult, WikiStore } from "./types.js";

const MAX_BUFFER = 64 * 1024 * 1024;

function gitExec(
  root: string,
  args: string[],
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", root, ...args], { env, maxBuffer: MAX_BUFFER }, (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

function gitExecBuffer(root: string, args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    execFile(
      "git",
      ["-C", root, ...args],
      { encoding: "buffer", maxBuffer: MAX_BUFFER },
      (err, stdout) => {
        if (err) reject(err);
        else resolve(Buffer.isBuffer(stdout) ? stdout : Buffer.from(stdout));
      },
    );
  });
}

/**
 * A WikiStore backed by a plain Git repository on disk (PRD M4). Writes are
 * applied to the working tree, staged, and committed atomically; a failure
 * mid-write rolls the repository back to HEAD. Reads come from the working
 * tree, which the store keeps in sync with HEAD.
 */
export class LocalFsStore implements WikiStore {
  readonly capabilities = { pr: false } as const;
  /** File path -> blob SHA at HEAD, keyed by the HEAD SHA so that a HEAD
   *  moved outside the store (webhook, other CLI, e2e reset) invalidates it. */
  private treeCache: { sha: string; map: Map<string, string> } | null = null;

  constructor(private readonly root: string) {}

  private git(...args: string[]): Promise<string> {
    return gitExec(this.root, args);
  }

  private async treeAtHead(): Promise<Map<string, string>> {
    const sha = await this.head();
    if (this.treeCache !== null && this.treeCache.sha === sha) return this.treeCache.map;
    const out = await this.git("ls-tree", "-r", "-z", "HEAD");
    const map = new Map<string, string>();
    for (const entry of out.split("\0")) {
      const tab = entry.indexOf("\t");
      if (tab === -1) continue;
      const sha = entry.slice(0, tab).split(" ")[2]!;
      const name = entry.slice(tab + 1);
      if (sha !== undefined && sha.length === 40) map.set(name, sha);
    }
    this.treeCache = { sha, map };
    return map;
  }

  async head(): Promise<string> {
    try {
      return (await this.git("rev-parse", "HEAD")).trim();
    } catch {
      return "";
    }
  }

  async listFiles(): Promise<string[]> {
    try {
      return [...(await this.treeAtHead()).keys()];
    } catch {
      return [];
    }
  }

  async readFile(filePath: string): Promise<ReadResult> {
    const p = normalizeWikiPath(filePath);
    let sha: string | undefined;
    try {
      sha = (await this.treeAtHead()).get(p);
    } catch {
      throw notFound(p);
    }
    if (sha === undefined) throw notFound(p);
    try {
      return { content: readFileSync(path.join(this.root, p), "utf8"), sha };
    } catch {
      return { content: await this.git("cat-file", "blob", sha), sha };
    }
  }

  async readBinary(filePath: string): Promise<Uint8Array | null> {
    const p = normalizeWikiPath(filePath);
    let sha: string | undefined;
    try {
      sha = (await this.treeAtHead()).get(p);
    } catch {
      return null;
    }
    if (sha === undefined) return null;
    try {
      return new Uint8Array(readFileSync(path.join(this.root, p)));
    } catch {
      const buf = await gitExecBuffer(this.root, ["cat-file", "blob", sha]);
      return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
    }
  }

  async readFileAt(filePath: string, sha: string): Promise<string | null> {
    try {
      return await this.git("show", `${sha}:${filePath}`);
    } catch {
      return null;
    }
  }

  async writeFiles(change: WriteChange): Promise<WriteResult> {
    this.treeCache = null;
    // Validate every path up-front so an invalid path rejects before any I/O.
    const writes: Array<{ p: string; content: string }> = [];
    for (const [raw, content] of Object.entries(change.writes)) {
      writes.push({ p: normalizeWikiPath(raw), content });
    }
    const binaryWrites: Array<{ p: string; data: Uint8Array }> = [];
    for (const [raw, data] of Object.entries(change.binaryWrites ?? {})) {
      binaryWrites.push({ p: normalizeWikiPath(raw), data });
    }
    const deletes = change.deletes.map((d) => normalizeWikiPath(d));

    const current = await this.head();
    if (change.baseSha !== current) throw conflict(change.baseSha, current, {});

    try {
      for (const { p, content } of writes) {
        const full = path.join(this.root, p);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, content, "utf8");
      }
      for (const { p, data } of binaryWrites) {
        const full = path.join(this.root, p);
        mkdirSync(path.dirname(full), { recursive: true });
        writeFileSync(full, Buffer.from(data));
      }
      for (const dp of deletes) {
        const full = path.join(this.root, dp);
        if (existsSync(full)) rmSync(full);
      }
      await this.git("add", "-A");
      const staged = await this.git("diff", "--cached", "--name-only");
      if (staged.trim() === "") return { sha: current, commit: null, pr: null };
      const env = { ...process.env } as NodeJS.ProcessEnv;
      if (change.date) {
        env.GIT_AUTHOR_DATE = change.date;
        env.GIT_COMMITTER_DATE = change.date;
      }
      await gitExec(
        this.root,
        [
          "-c",
          `user.name=${change.author.name}`,
          "-c",
          `user.email=${change.author.email}`,
          "commit",
          "-m",
          change.message,
        ],
        env,
      );
      const sha = await this.head();
      return { sha, commit: sha, pr: null };
    } catch (err) {
      await this.rollback();
      throw err;
    }
  }

  async deleteFiles(
    filePaths: string[],
    opts: { baseSha: string; message: string; author: Author },
  ): Promise<WriteResult> {
    return this.writeFiles({
      baseSha: opts.baseSha,
      writes: {},
      deletes: filePaths,
      message: opts.message,
      author: opts.author,
    });
  }

  async log(opts?: { path?: string; limit?: number }): Promise<LogEntry[]> {
    const args = ["log"];
    if (opts?.limit) args.push(`-n${opts.limit}`);
    args.push("--pretty=format:%H%x00%an%x00%ae%x00%aI%x00%s");
    if (opts?.path) {
      args.push("--follow");
      args.push("--", opts.path);
    }
    let out = "";
    try {
      out = await this.git(...args);
    } catch {
      return [];
    }
    return out
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l.length > 0)
      .map((line) => {
        const [sha, name, email, date, message] = line.split("\0");
        return {
          sha: sha ?? "",
          author: { name: name ?? "", email: email ?? "" },
          date: date ?? "",
          message: message ?? "",
        };
      });
  }

  clearCaches(): void {
    this.treeCache = null;
  }

  private async rollback(): Promise<void> {
    const head = await this.head();
    if (head) await this.git("reset", "--hard", head).catch(() => undefined);
    await this.git("clean", "-fd").catch(() => undefined);
  }
}
