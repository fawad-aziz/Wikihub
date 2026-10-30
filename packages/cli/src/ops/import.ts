// M18: `wikihub import ado` - fetch and report (PRD section 7, steps 1-2).
// M19: the transform step and --apply writing through the WikiStore
// (PRD section 7, steps 3-4): replay (default, history preserved, IM-05),
// --squash, --delta (IM-09), .mailmap via git (IM-06), redirects.json
// generation, large file (IM-07) and unresolved reference (IM-03) reports.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintWiki } from "@wikihub/core";
import { LocalFsStore, type Author, type WikiStore } from "@wikihub/storage";
import { UsageError } from "../args.js";
import { defaultAuthor, dirOf, readWikiMeta } from "./common.js";
import { applyImport, type ApplyResult, type ImportMode } from "./importApply.js";
import {
  buildImportReport,
  renderImportMd,
  type ImportReport,
  type LargeFile,
  type UnresolvedRefs,
} from "./importReport.js";
import {
  HttpAdoRestClient,
  NoopAdoRestClient,
  parseAdoWikiUrl,
  type AdoRestClient,
} from "./importRest.js";
import { caseCollisions, findUnsupportedSyntax, overLongPaths, secretScan } from "./importScan.js";
import { transformPage, type TransformOptions } from "./importTransform.js";

/** Default maximum wiki path length before a path is flagged. */
export const DEFAULT_MAX_PATH_LENGTH = 120;
/** Default maximum file size (bytes) before a file is flagged (IM-07). */
export const DEFAULT_MAX_FILE_SIZE = 5 * 1024 * 1024;

export interface ImportAdoOptions {
  /** Local directory (a Git repo) or an ADO wiki clone URL. */
  source: string;
  /** Directory for report.json and report.md (created when needed). */
  out: string;
  /** Explicit write request (IM-01); writing goes through the wiki store. */
  apply: boolean;
  /** One target commit for the whole history (IM-05). Excludes --delta. */
  squash?: boolean;
  /** Only the changes since the last import commit (IM-09). */
  delta?: boolean;
  /** Path length limit for the over-long-path finding. Default 120. */
  maxPathLength?: number;
  /** File size limit (bytes) for the large-file finding. Default 5 MiB. */
  maxFileSize?: number;
  /** ADO base url enabling #1234 work item links; inferred from ADO URLs. */
  workItemBase?: string;
  /** REST client for the page-id map; tests inject a mock. */
  rest?: AdoRestClient;
  /** Target wiki for --apply (from WIKIHUB_REPO et al. when run from the CLI). */
  target?: WikiStore;
  /** Commit author for squash/delta commits (default from the environment). */
  author?: Author;
  env?: NodeJS.ProcessEnv;
}

/** Runs the import and writes report.json and report.md (applying when asked). */
export async function opImportAdo(opts: ImportAdoOptions): Promise<ImportReport> {
  const env = opts.env ?? process.env;
  const remote = /^https?:\/\//i.test(opts.source);
  let rest = opts.rest;
  if (remote) {
    const token = env.WIKIHUB_ADO_TOKEN;
    if (token === undefined || token === "")
      throw new UsageError(
        "WIKIHUB_ADO_TOKEN environment variable is required for remote sources (IM-08: tokens never come from the command line)",
      );
    const target = parseAdoWikiUrl(opts.source);
    if (target === null)
      throw new UsageError(
        `--source "${opts.source}" is not an ADO wiki URL (expected https://dev.azure.com/{org}/{project}/_git/{repo})`,
      );
    if (rest === undefined) rest = new HttpAdoRestClient(target, token);
  }
  if (rest === undefined) rest = new NoopAdoRestClient();

  const tempDir = remote ? mkdtempSync(join(tmpdir(), "wikihub-import-clone-")) : null;
  try {
    const root = await materializeSource(opts.source, env, tempDir);
    const report = await buildReport(root, opts, rest, remote);
    writeReports(opts.out, report);
    return report;
  } finally {
    if (tempDir !== null) rmSync(tempDir, { recursive: true, force: true });
  }
}

/** Resolves the source to a local Git repo directory (cloning URLs). */
async function materializeSource(
  source: string,
  env: NodeJS.ProcessEnv,
  tempDir: string | null,
): Promise<string> {
  if (tempDir !== null) {
    const authed = source.replace(/:\/\//, `://oauth2:${env.WIKIHUB_ADO_TOKEN}@`);
    execFileSync("git", ["clone", "--quiet", authed, tempDir], { stdio: "ignore" });
    return tempDir;
  }
  if (!existsSync(source) || !statSync(source).isDirectory())
    throw new UsageError(`--source "${source}" is not a directory`);
  return source;
}

/** Reads the source wiki, runs the scanners and the REST fetch, builds the report. */
async function buildReport(
  root: string,
  opts: ImportAdoOptions,
  rest: AdoRestClient,
  remote: boolean,
): Promise<ImportReport> {
  const store = new LocalFsStore(root);
  let meta;
  try {
    meta = await readWikiMeta(store);
  } catch (err) {
    if (err instanceof UsageError) throw err;
    throw new UsageError(
      `Cannot read "${root}" as a wiki: it must be a Git repository using the ADO provisioned-wiki layout`,
    );
  }
  const attachmentSizes: Array<{ path: string; bytes: number }> = [];
  for (const file of meta.attachments) {
    const bytes = await store.readBinary(file);
    attachmentSizes.push({ path: file, bytes: bytes === null ? 0 : bytes.byteLength });
  }
  const pageIdMap = await rest.fetchPageIdMap();
  const transformOpts = {
    redirects: pageIdMap,
    workItemBase: opts.workItemBase ?? (remote ? parseAdoWikiUrl(opts.source)?.baseUrl : undefined),
    users: await fetchUsers(rest),
  };
  const limit = opts.maxPathLength ?? DEFAULT_MAX_PATH_LENGTH;
  const notes: string[] = [];
  if (transformOpts.workItemBase === undefined)
    notes.push(
      "Work item references (#1234) were left as plain text (no ADO base url: pass --workitem-base or import from an ADO URL).",
    );
  // ADO keeps paths case-sensitively; a clone onto a case-insensitive
  // filesystem can collapse colliding names, so the collision check unions
  // the local files with the REST page list.
  const unionPaths = [...new Set([...Object.keys(meta.pages), ...Object.values(pageIdMap)])];
  return buildImportReport({
    source: opts.source,
    out: opts.out,
    generatedAt: new Date().toISOString(),
    dryRun: !opts.apply,
    pages: meta.pages,
    attachmentSizes,
    pageIdMap,
    largeFiles: largeFilesOf(
      meta.pages,
      attachmentSizes,
      opts.maxFileSize ?? DEFAULT_MAX_FILE_SIZE,
    ),
    unresolved: unresolvedRefs(meta.pages, transformOpts),
    apply: opts.apply
      ? await applyWrite(root, opts, transformOpts, pageIdMap, opts.env ?? process.env)
      : null,
    lint: lintWiki({ pages: meta.pages, orders: meta.orders, attachments: meta.attachments }),
    caseCollisions: caseCollisions([
      ...new Set([...unionPaths.map((p) => `${p}.md`), ...meta.attachments]),
    ]),
    overLongPaths: overLongPaths([...unionPaths, ...meta.attachments], limit),
    unsupportedSyntax: findUnsupportedSyntax(meta.pages),
    secrets: secretScan(meta.pages),
    notes,
  });
}

/** Files (pages and attachments) over the size limit, sorted by path (IM-07). */
function largeFilesOf(
  pages: Record<string, string>,
  attachmentSizes: Array<{ path: string; bytes: number }>,
  limit: number,
): LargeFile[] {
  const files: LargeFile[] = [];
  for (const s of attachmentSizes)
    if (s.bytes > limit) files.push({ path: s.path, bytes: s.bytes, limit });
  for (const [page, content] of Object.entries(pages)) {
    const bytes = Buffer.byteLength(content, "utf8");
    if (bytes > limit) files.push({ path: `${page}.md`, bytes, limit });
  }
  return files.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/** PageId links and mentions the transform could not resolve (IM-03). */
function unresolvedRefs(pages: Record<string, string>, opts: TransformOptions): UnresolvedRefs {
  const pageIds = new Set<string>();
  const mentions = new Set<string>();
  for (const [page, content] of Object.entries(pages)) {
    for (const issue of transformPage(content, dirOf(page), opts).issues) {
      if (issue.kind === "pageId") pageIds.add(issue.ref);
      else mentions.add(issue.ref);
    }
  }
  return { pageIds: [...pageIds].sort(), mentions: [...mentions].sort() };
}

/** Lower-cased user GUID -> display name (the wiki REST API has no endpoint). */
async function fetchUsers(rest: AdoRestClient): Promise<Record<string, string>> {
  const map = rest.fetchUserMap === undefined ? {} : await rest.fetchUserMap();
  const out: Record<string, string> = {};
  for (const [guid, name] of Object.entries(map)) out[guid.toLowerCase()] = name;
  return out;
}

/** Runs the --apply write through the wiki store (PRD section 7, step 4). */
async function applyWrite(
  root: string,
  opts: ImportAdoOptions,
  transformOpts: TransformOptions,
  redirects: Record<string, string>,
  env: NodeJS.ProcessEnv,
): Promise<ApplyResult> {
  if (opts.target === undefined)
    throw new UsageError(
      "--apply needs a target wiki: set WIKIHUB_REPO (or WIKIHUB_LOCAL_REPOS / WIKIHUB_GITHUB_REPOS)",
    );
  if (opts.squash && opts.delta)
    throw new UsageError("--squash and --delta are mutually exclusive");
  const mode: ImportMode = opts.delta ? "delta" : opts.squash ? "squash" : "replay";
  return applyImport({
    mode,
    sourceRoot: root,
    target: opts.target,
    author: opts.author ?? defaultAuthor(env),
    transform: transformOpts,
    redirects,
  });
}

/** Writes report.json and report.md into the out directory. */
function writeReports(outDir: string, report: ImportReport): void {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  writeFileSync(join(outDir, "report.md"), renderImportMd(report), "utf8");
}
