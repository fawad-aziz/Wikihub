// M19: writes an ADO wiki import through the WikiStore (IM-05 to IM-09).
// Three modes: replay (default, one target commit per source commit with the
// original author and date), squash (one target commit for the whole
// history) and delta (only the changes since the last import commit). Every
// import commit subject carries an `import-source: <sha>` marker so re-runs
// can tell what is already in the target (the WikiStore log only exposes
// commit subjects).
import { execFileSync } from "node:child_process";
import type { Author, WikiStore } from "@wikihub/storage";
import { readBlob, readSourceHistory, type SourceCommit } from "./importHistory.js";
import { transformPage, type TransformOptions } from "./importTransform.js";

export type ImportMode = "squash" | "replay" | "delta";

export interface ApplyImportOptions {
  mode: ImportMode;
  /** Local directory of the (cloned) ADO wiki source repo. */
  sourceRoot: string;
  /** The target wiki (the repo being imported into). */
  target: WikiStore;
  /** Commit author for squash and delta commits. */
  author: Author;
  /** Shared transform settings (pageId map, work item base, user names). */
  transform: TransformOptions;
  /** The page id -> path map, written to redirects.json with the import. */
  redirects: Record<string, string>;
}

export interface ApplyResult {
  mode: ImportMode;
  /** Number of new commits made in the target. */
  commits: number;
  /** Target HEAD after the run. */
  headSha: string;
  /** True when nothing new was written. */
  noOp: boolean;
}

const SOURCE_MARKER = /import-source: ([0-9a-f]{40})/;
const REDIRECTS_FILE = "redirects.json";

/** Source commit SHAs already recorded in the target log (newest first). */
async function importedSourceShas(target: WikiStore): Promise<string[]> {
  const out: string[] = [];
  for (const entry of await target.log()) {
    const m = entry.message.match(SOURCE_MARKER);
    if (m !== null && m[1] !== undefined) out.push(m[1]);
  }
  return out;
}

function redirectsJson(redirects: Record<string, string>): string {
  return JSON.stringify(redirects, null, 2) + "\n";
}

/** Copies one source file (transformed when a page) into the write maps. */
function copyFile(
  file: string,
  blobSha: string,
  sourceRoot: string,
  transform: TransformOptions,
  writes: Record<string, string>,
  binaryWrites: Record<string, Uint8Array>,
): void {
  if (file.startsWith(".attachments/")) {
    binaryWrites[file] = new Uint8Array(readBlob(sourceRoot, blobSha));
    return;
  }
  if (file.endsWith(".md")) {
    const page = file.slice(0, -3);
    const dir = page.includes("/") ? page.slice(0, page.lastIndexOf("/")) : "";
    writes[file] = transformPage(
      readBlob(sourceRoot, blobSha).toString("utf8"),
      dir,
      transform,
    ).markdown;
    return;
  }
  writes[file] = readBlob(sourceRoot, blobSha).toString("utf8");
}

/** Builds the file writes for one source commit (pages transformed). */
function filesOf(
  commit: SourceCommit,
  opts: ApplyImportOptions,
): {
  writes: Record<string, string>;
  binaryWrites: Record<string, Uint8Array>;
} {
  const writes: Record<string, string> = {};
  const binaryWrites: Record<string, Uint8Array> = {};
  for (const [file, blob] of commit.files) {
    copyFile(file, blob, opts.sourceRoot, opts.transform, writes, binaryWrites);
  }
  writes[REDIRECTS_FILE] = redirectsJson(opts.redirects);
  return { writes, binaryWrites };
}

function resultOf(res: { commit: string | null; sha: string }, mode: ImportMode): ApplyResult {
  return {
    mode,
    commits: res.commit === null ? 0 : 1,
    headSha: res.sha,
    noOp: res.commit === null,
  };
}

/** One target commit holding the whole source HEAD state. */
async function applySquash(
  commits: SourceCommit[],
  opts: ApplyImportOptions,
  message: string,
): Promise<ApplyResult> {
  const head = await opts.target.head();
  const last = commits[commits.length - 1]!;
  const { writes, binaryWrites } = filesOf(last, opts);
  const res = await opts.target.writeFiles({
    baseSha: head,
    writes,
    binaryWrites,
    deletes: [],
    message,
    author: opts.author,
  });
  return resultOf(res, opts.mode);
}

/** One target commit per source commit, preserving author and date (IM-05/06). */
async function applyReplay(
  commits: SourceCommit[],
  opts: ApplyImportOptions,
): Promise<ApplyResult> {
  const importedSet = new Set(await importedSourceShas(opts.target));
  // A squash import of the source HEAD already covers the whole history.
  if (importedSet.has(commits[commits.length - 1]!.sha)) {
    return { mode: opts.mode, commits: 0, headSha: await opts.target.head(), noOp: true };
  }
  let made = 0;
  let headSha = await opts.target.head();
  for (const commit of commits) {
    if (importedSet.has(commit.sha)) continue;
    const prev = new Set(await opts.target.listFiles());
    const { writes, binaryWrites } = filesOf(commit, opts);
    const deletes = [...prev].filter((p) => !commit.files.has(p));
    const res = await opts.target.writeFiles({
      baseSha: headSha,
      writes,
      binaryWrites,
      deletes,
      message: `${commit.subject} (import-source: ${commit.sha})`,
      author: commit.author,
      date: commit.date,
    });
    if (res.commit !== null) made++;
    headSha = res.sha;
  }
  return { mode: opts.mode, commits: made, headSha, noOp: made === 0 };
}

/** A change from `git diff --name-status`: new/changed path, old path for renames. */
interface NameStatusChange {
  add: string | null;
  remove: string | null;
}

function gitDiffNameStatus(root: string, base: string, head: string): NameStatusChange[] {
  const out = execFileSync("git", ["-C", root, "diff", "--name-status", base, head], {
    encoding: "utf8",
  });
  const changes: NameStatusChange[] = [];
  for (const line of out.split("\n")) {
    if (line === "") continue;
    const parts = line.split("\t");
    const status = parts[0] ?? "";
    if (status.startsWith("A") || status.startsWith("M") || status.startsWith("T")) {
      if (parts[1] !== undefined) changes.push({ add: parts[1], remove: null });
    } else if (status.startsWith("D")) {
      if (parts[1] !== undefined) changes.push({ add: null, remove: parts[1] });
    } else if (status.startsWith("R") || status.startsWith("C")) {
      if (parts[1] !== undefined && parts[2] !== undefined)
        changes.push({ add: parts[2], remove: parts[1] });
    }
  }
  return changes;
}

/** Only the changes since the last import commit, in one new commit (IM-09). */
async function applyDelta(commits: SourceCommit[], opts: ApplyImportOptions): Promise<ApplyResult> {
  const headCommit = commits[commits.length - 1]!;
  const headSha = await opts.target.head();
  const imported = await importedSourceShas(opts.target);
  const base = imported[0] ?? null;
  if (base === null) {
    // No prior import: take the whole HEAD state as the initial commit.
    return applySquash(
      commits,
      opts,
      `Import from ADO wiki (full) (import-source: ${headCommit.sha})`,
    );
  }
  if (base === headCommit.sha) {
    return { mode: opts.mode, commits: 0, headSha, noOp: true };
  }
  const writes: Record<string, string> = {};
  const binaryWrites: Record<string, Uint8Array> = {};
  const deletes: string[] = [];
  for (const change of gitDiffNameStatus(opts.sourceRoot, base, headCommit.sha)) {
    if (change.remove !== null) deletes.push(change.remove);
    if (change.add === null) continue;
    const blob = headCommit.files.get(change.add);
    if (blob === undefined) continue;
    copyFile(change.add, blob, opts.sourceRoot, opts.transform, writes, binaryWrites);
  }
  writes[REDIRECTS_FILE] = redirectsJson(opts.redirects);
  const res = await opts.target.writeFiles({
    baseSha: headSha,
    writes,
    binaryWrites,
    deletes,
    message: `Import delta from ADO wiki (${base.slice(0, 7)}..${headCommit.sha.slice(0, 7)}) (import-source: ${headCommit.sha})`,
    author: opts.author,
  });
  return resultOf(res, opts.mode);
}

/** Applies the import to the target wiki in the requested mode. */
export async function applyImport(opts: ApplyImportOptions): Promise<ApplyResult> {
  const commits = readSourceHistory(opts.sourceRoot);
  if (commits.length === 0) {
    return { mode: opts.mode, commits: 0, headSha: await opts.target.head(), noOp: true };
  }
  if (opts.mode === "squash") {
    const head = commits[commits.length - 1]!;
    return applySquash(commits, opts, `Import from ADO wiki (squash) (import-source: ${head.sha})`);
  }
  if (opts.mode === "replay") return applyReplay(commits, opts);
  return applyDelta(commits, opts);
}
