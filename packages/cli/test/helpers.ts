import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../src/main.js";
import { captureIo } from "../src/output.js";

const here = dirname(fileURLToPath(import.meta.url));
export const FIXTURE = join(here, "..", "..", "..", "fixtures", "sample-wiki");

/** Runs a git command in a repo, failing loudly on error. */
export function git(root: string, ...args: string[]): void {
  execFileSync("git", ["-C", root, ...args], { stdio: "ignore" });
}

/** Number of commits on HEAD. */
export function gitCount(root: string): number {
  return Number(
    execFileSync("git", ["-C", root, "rev-list", "--count", "HEAD"], { encoding: "utf8" }).trim(),
  );
}

/** Copies the sample-wiki fixture into a fresh temp dir and makes the initial commit. */
export function seedWiki(exclude: string[] = []): string {
  const dir = mkdtempSync(join(tmpdir(), "wikihub-cli-"));
  cpSync(FIXTURE, dir, { recursive: true });
  for (const file of exclude) rmSync(join(dir, file), { force: true });
  git(dir, "init", "-b", "main");
  git(dir, "config", "user.name", "Seed");
  git(dir, "config", "user.email", "seed@x.io");
  git(dir, "add", "-A");
  git(dir, "commit", "-m", "Import sample wiki");
  return dir;
}

export function rmTree(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}

export interface CliResult {
  code: number;
  out: string[];
  err: string[];
}

/** Runs one CLI invocation in-process against a local wiki repo. */
export async function cli(args: string[], repo: string): Promise<CliResult> {
  const { io, out, err } = captureIo();
  const code = await run(args, io, { WIKIHUB_REPO: repo });
  return { code, out, err };
}

/** Parses the single JSON object a --json invocation prints. */
export function jsonOf(result: CliResult): Record<string, unknown> {
  const text = result.out.join("\n");
  if (text.trim() === "") {
    throw new Error(
      `expected JSON output; out=${JSON.stringify(result.out)} err=${JSON.stringify(result.err)}`,
    );
  }
  return JSON.parse(text) as Record<string, unknown>;
}
