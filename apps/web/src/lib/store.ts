import { execFile } from "node:child_process";
import { cpSync, existsSync, mkdirSync, rmSync } from "node:fs";
import * as path from "node:path";
import { makeStore } from "@wikihub/cli";
import { LocalFsStore } from "@wikihub/storage";
import type { WikiStore } from "@wikihub/storage";
import { ResilientStore } from "./resilient";

let cached: WikiStore | null = null;

const DEV_REPO_DIR = ".wikihub-dev";

function git(root: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("git", ["-C", root, ...args], (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout);
    });
  });
}

function devRepoPath(): string {
  return path.resolve(process.cwd(), "..", "..", DEV_REPO_DIR, "sample-wiki");
}

function fixturePath(): string {
  return path.resolve(process.cwd(), "..", "..", "fixtures", "sample-wiki");
}

async function isGitRepo(dir: string): Promise<boolean> {
  try {
    await git(dir, ["rev-parse", "HEAD"]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Development-only: keeps a scratch git repo seeded from fixtures/sample-wiki
 * so the local store always has a repository to read. The fixtures folder is
 * never modified; the scratch repo lives in .wikihub-dev/ (git-ignored) and
 * survives server restarts, so local dev edits persist.
 */
async function ensureDevRepo(): Promise<string> {
  const repo = devRepoPath();
  if (await isGitRepo(repo)) return repo;
  if (existsSync(repo)) rmSync(repo, { recursive: true, force: true });
  mkdirSync(path.dirname(repo), { recursive: true });
  cpSync(fixturePath(), repo, { recursive: true });
  await git(repo, ["init", "-b", "main"]);
  await git(repo, ["add", "-A"]);
  await git(repo, [
    "-c",
    "user.name=WikiHub Dev",
    "-c",
    "user.email=dev@wikihub.local",
    "commit",
    "-m",
    "dev: seed sample wiki",
  ]);
  return repo;
}

/**
 * The WikiStore for this deployment (M9). In development without explicit
 * store configuration, a scratch local repo seeded from the sample wiki is
 * used. WIKIHUB_REPO / WIKIHUB_LOCAL_REPOS / WIKIHUB_GITHUB_REPOS select other
 * stores via the shared CLI factory (WIKIHUB_WIKI picks the wiki name). M22
 * wraps the result in a ResilientStore.
 */
export async function getStore(): Promise<WikiStore> {
  if (cached !== null) return cached;
  const env = process.env;
  const explicit =
    env.WIKIHUB_REPO !== undefined ||
    env.WIKIHUB_LOCAL_REPOS !== undefined ||
    env.WIKIHUB_GITHUB_REPOS !== undefined;
  if (!explicit && env.NODE_ENV !== "production") {
    cached = new ResilientStore(new LocalFsStore(await ensureDevRepo()));
    return cached;
  }
  cached = new ResilientStore(makeStore(env.WIKIHUB_WIKI, env));
  return cached;
}
