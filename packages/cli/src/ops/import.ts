// M18: `wikihub import ado` - fetch and report (PRD section 7, steps 1-2).
// Dry run is the default (IM-01): only report.json and report.md are written.
// Transform and write are M19; --apply is accepted but changes nothing yet.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lintWiki } from "@wikihub/core";
import { LocalFsStore } from "@wikihub/storage";
import { UsageError } from "../args.js";
import { readWikiMeta } from "./common.js";
import { buildImportReport, renderImportMd, type ImportReport } from "./importReport.js";
import {
  HttpAdoRestClient,
  NoopAdoRestClient,
  parseAdoWikiUrl,
  type AdoRestClient,
} from "./importRest.js";
import { caseCollisions, findUnsupportedSyntax, overLongPaths, secretScan } from "./importScan.js";

/** Default maximum wiki path length before a path is flagged. */
export const DEFAULT_MAX_PATH_LENGTH = 120;

export interface ImportAdoOptions {
  /** Local directory (a Git repo) or an ADO wiki clone URL. */
  source: string;
  /** Directory for report.json and report.md (created when needed). */
  out: string;
  /** Explicit write request (IM-01); M18 still only writes the report. */
  apply: boolean;
  /** Path length limit for the over-long-path finding. Default 120. */
  maxPathLength?: number;
  /** REST client for the page-id map; tests inject a mock. */
  rest?: AdoRestClient;
  env?: NodeJS.ProcessEnv;
}

/** Runs the import (report) and writes report.json and report.md. */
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
    const report = await buildReport(root, opts, rest);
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
  const sizes: Array<{ path: string; bytes: number }> = [];
  for (const file of meta.attachments) {
    const bytes = await store.readBinary(file);
    sizes.push({ path: file, bytes: bytes === null ? 0 : bytes.byteLength });
  }
  const limit = opts.maxPathLength ?? DEFAULT_MAX_PATH_LENGTH;
  const notes: string[] = [];
  if (opts.apply)
    notes.push("M18 implements fetch and report only; --apply writing arrives in M19.");
  const pageIdMap = await rest.fetchPageIdMap();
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
    attachmentSizes: sizes,
    pageIdMap,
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

/** Writes report.json and report.md into the out directory. */
function writeReports(outDir: string, report: ImportReport): void {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 2) + "\n", "utf8");
  writeFileSync(join(outDir, "report.md"), renderImportMd(report), "utf8");
}
