import { readFileSync } from "node:fs";
import { type LintIssue, type PageNode } from "@wikihub/core";
import type { WikiStore } from "@wikihub/storage";
import {
  flagBool,
  flagInt,
  flagString,
  flagStringOpt,
  parseArgs,
  UsageError,
  type ParsedArgs,
} from "./args.js";
import { defaultAuthor } from "./ops/common.js";
import { opCreate } from "./ops/create.js";
import { opDelete } from "./ops/delete.js";
import { opImportAdo } from "./ops/import.js";
import type { ImportReport } from "./ops/importReport.js";
import { type AdoRestClient } from "./ops/importRest.js";
import { type ImpactItem, type ImpactMode, opImpact } from "./ops/impact.js";
import { opLint } from "./ops/lint.js";
import { opMove } from "./ops/move.js";
import { opRead } from "./ops/read.js";
import { opSearch } from "./ops/search.js";
import { opTree } from "./ops/tree.js";
import { opUpdate } from "./ops/update.js";
import { defaultIo, errorJson, exitCodeFor, EXIT, type Io } from "./output.js";
import { makeStore } from "./store.js";

export const HELP = `wikihub - CLI for Wikihub wikis (shared by agents and the web app)

Usage: wikihub <command> [args] [flags]

Commands:
  tree [--path P] [-depth N]   List the page tree
  read <path|title|pageId>     Read one page
  create --parent P --title T --content-file F [--after SIBLING] [--pr]
  update <path> --content-file F --if-sha S [--message M] [--pr]
  move <path> --to P [--title T] [--message M]
  delete <path> [--message M]
  search <query...>             Full-text search across titles and content
  impact <path> [--from-ref R]   Which pages a change to this page may affect
  lint                          Check naming, .order, links, attachments
  import ado --source <path|url> [--out DIR] [--apply] [--squash | --delta]
                                [--max-path-length N] [--max-file-size BYTES] [--workitem-base URL]
                                Import an ADO wiki: dry-run report (default);
                                --apply writes through the wiki store

Global flags:
  --wiki NAME    Select a wiki (multi-wiki setups)
  --json         Print a single JSON object to stdout (and nothing else)

Exit codes:
  0 ok | 1 not_found | 2 conflict | 3 invalid_title | 4 forbidden
  5 rate_limited | 6 usage | 7 lint errors | 9 internal error
`;

/**
 * Runs the CLI for one invocation and returns the exit code. Never calls
 * process.exit, so tests (and the web action layer) can drive it in-process.
 */
/** Optional injected dependencies (tests mock the ADO REST API). */
export interface RunDeps {
  adoRest?: AdoRestClient;
}

export async function run(
  argv: string[],
  io: Io = defaultIo,
  env: NodeJS.ProcessEnv = process.env,
  deps: RunDeps = {},
): Promise<number> {
  let parsed: ParsedArgs;
  try {
    parsed = parseArgs(argv);
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`error: ${err.message}`);
      io.stderr(HELP);
      return EXIT.usage;
    }
    throw err;
  }
  const json = flagBool(parsed.flags, "json");
  try {
    const command = parsed.command;
    if (command === null) {
      io.stdout(HELP);
      return EXIT.usage;
    }
    if (command === "help") {
      io.stdout(HELP);
      return EXIT.ok;
    }
    let store: WikiStore | null = null;
    const needStore = (): WikiStore => {
      if (store === null) store = makeStore(flagStringOpt(parsed.flags, "wiki"), env);
      return store;
    };
    const author = defaultAuthor(env);
    let result: unknown;
    switch (command) {
      case "tree":
        result = await opTree(needStore(), {
          path: flagStringOpt(parsed.flags, "path"),
          depth: flagInt(parsed.flags, "depth"),
        });
        break;
      case "read":
        result = await opRead(
          needStore(),
          requirePositional(parsed, "read", "<path|title|pageId>"),
        );
        break;
      case "search":
        result = await opSearch(needStore(), { query: parsed.positional.join(" ") });
        break;
      case "impact": {
        const outcome = await opImpact(needStore(), {
          path: requirePositional(parsed, "impact", "<path>"),
          fromRef: flagStringOpt(parsed.flags, "from-ref"),
          env,
        });
        result = { ...outcome.report, recorded: outcome.recorded };
        break;
      }
      case "lint":
        result = await opLint(needStore());
        break;
      case "create": {
        result = await opCreate(needStore(), {
          parent: flagStringOpt(parsed.flags, "parent") ?? "",
          title: flagString(parsed.flags, "title"),
          content: readContentFile(flagString(parsed.flags, "content-file")),
          after: flagStringOpt(parsed.flags, "after"),
          pr: flagBool(parsed.flags, "pr"),
          message: flagStringOpt(parsed.flags, "message"),
          author,
        });
        break;
      }
      case "update": {
        const contentFile = flagString(parsed.flags, "content-file");
        result = await opUpdate(needStore(), {
          ref: requirePositional(parsed, "update", "<path>"),
          content: readContentFile(contentFile),
          ifSha: flagString(parsed.flags, "if-sha"),
          message: flagStringOpt(parsed.flags, "message"),
          pr: flagBool(parsed.flags, "pr"),
          author,
        });
        break;
      }
      case "move":
        result = await opMove(needStore(), {
          ref: requirePositional(parsed, "move", "<path>"),
          to: flagString(parsed.flags, "to"),
          title: flagStringOpt(parsed.flags, "title"),
          message: flagStringOpt(parsed.flags, "message"),
          author,
        });
        break;
      case "delete":
        result = await opDelete(needStore(), {
          ref: requirePositional(parsed, "delete", "<path>"),
          message: flagStringOpt(parsed.flags, "message"),
          author,
        });
        break;
      case "import": {
        if (parsed.positional[0] !== "ado")
          throw new UsageError(
            "Usage: wikihub import ado --source <path|url> [--out DIR] [--apply]",
          );
        if (parsed.flags.has("token"))
          throw new UsageError(
            "Tokens come from the WIKIHUB_ADO_TOKEN environment variable, never from the command line (IM-08)",
          );
        const apply = flagBool(parsed.flags, "apply");
        const squash = flagBool(parsed.flags, "squash");
        const delta = flagBool(parsed.flags, "delta");
        if (squash && delta) throw new UsageError("--squash and --delta are mutually exclusive");
        result = await opImportAdo({
          source: flagString(parsed.flags, "source"),
          out: flagStringOpt(parsed.flags, "out") ?? "import-report",
          apply,
          maxPathLength: flagInt(parsed.flags, "max-path-length"),
          maxFileSize: flagInt(parsed.flags, "max-file-size"),
          workItemBase: flagStringOpt(parsed.flags, "workitem-base"),
          squash,
          delta,
          rest: deps.adoRest,
          env,
          target: apply ? needStore() : undefined,
          author,
        });
        break;
      }
      default:
        throw new UsageError(`Unknown command "${command}". Run "wikihub help" for usage.`);
    }
    if (json) io.stdout(JSON.stringify(result, null, 2));
    else io.stdout(humanOutput(command, result));
    if (command === "lint") {
      const lint = result as { errors: number };
      return lint.errors > 0 ? EXIT.lint_errors : EXIT.ok;
    }
    return EXIT.ok;
  } catch (err) {
    if (err instanceof UsageError) {
      io.stderr(`error: ${err.message}`);
      return EXIT.usage;
    }
    if (json) io.stdout(JSON.stringify(errorJson(err), null, 2));
    else io.stderr(`error: ${err instanceof Error ? err.message : String(err)}`);
    return exitCodeFor(err);
  }
}

function requirePositional(parsed: ParsedArgs, command: string, what: string): string {
  const value = parsed.positional[0];
  if (value === undefined) throw new UsageError(`"${command}" requires ${what}`);
  return value;
}

function readContentFile(file: string): string {
  try {
    return readFileSync(file, "utf8");
  } catch {
    throw new UsageError(`Cannot read content file "${file}"`);
  }
}

function humanOutput(command: string, result: unknown): string {
  switch (command) {
    case "tree":
      return formatTree(result as { children: TreeNodeLike[] });
    case "read":
      return (result as { content: string }).content;
    case "lint":
      return formatLint(result as { issues: LintIssue[]; errors: number; warnings: number });
    case "create":
    case "update": {
      const r = result as {
        path: string;
        commit: string | null;
        pr: { url: string } | null;
        warning?: string;
      };
      const ref = r.pr
        ? `pr ${r.pr.url}`
        : r.commit === null
          ? "no-op (no changes)"
          : `commit ${r.commit.slice(0, 7)}`;
      return `${r.path} (${ref})${r.warning ? `\nwarning: ${r.warning}` : ""}`;
    }
    case "move": {
      const r = result as {
        moved: { from: string; to: string };
        rewritten: string[];
        commit: string | null;
      };
      const refs = r.rewritten.length > 0 ? `; links rewritten in: ${r.rewritten.join(", ")}` : "";
      return `${r.moved.from} -> ${r.moved.to} (commit ${r.commit?.slice(0, 7) ?? "no-op"})${refs}`;
    }
    case "delete": {
      const r = result as { deleted: string; children: string[]; commit: string | null };
      const kids = r.children.length > 0 ? ` (+ ${r.children.length} sub-pages)` : "";
      return `deleted ${r.deleted}${kids} (commit ${r.commit?.slice(0, 7) ?? "no-op"})`;
    }
    case "search": {
      const r = result as { results: Array<{ title: string; path: string }> };
      if (r.results.length === 0) return "no results";
      return r.results.map((x) => `${x.title} (${x.path})`).join("\n");
    }
    case "impact": {
      const r = result as {
        mode: ImpactMode;
        trivial: boolean;
        items: ImpactItem[];
      };
      if (r.mode === "off") return "impact is off for this wiki";
      if (r.mode === "shadow") return "shadow mode: report recorded, not shown";
      if (r.trivial) return "trivial change: judge skipped";
      if (r.items.length === 0) return "no affected pages found";
      return r.items
        .map((item) => {
          const signals = item.signals.length > 0 ? ` (signals: ${item.signals.join(", ")})` : "";
          const quote = item.quote !== "" ? `\n  "${item.quote}"` : "";
          return `[${item.confidence.toFixed(2)}] ${item.page}${signals}\n  ${item.reason}${quote}`;
        })
        .join("\n");
    }
    case "import": {
      const r = result as ImportReport;
      const mode = r.dryRun ? "dry run" : "apply";
      const applied =
        r.apply === null
          ? ""
          : `; ${r.apply.commits} commit(s) [${r.apply.mode}]${r.apply.noOp ? " (no-op)" : ""}`;
      return `import ${mode}: ${r.counts.pages} pages, ${r.totalFindings} finding(s)${applied} - report in ${r.out}/report.md`;
    }
    default:
      return JSON.stringify(result);
  }
}

interface TreeNodeLike {
  path: string;
  title: string;
  children: TreeNodeLike[];
}

function formatTree(node: { children: TreeNodeLike[] }): string {
  const lines: string[] = [];
  const walk = (n: TreeNodeLike, pad: string): void => {
    lines.push(`${pad}- ${n.title} (${n.path})`);
    for (const child of n.children) walk(child, pad + "  ");
  };
  for (const child of node.children) walk(child, "");
  return lines.join("\n");
}

function formatLint(lint: { issues: LintIssue[]; errors: number; warnings: number }): string {
  if (lint.issues.length === 0) return "OK: no issues found.";
  const lines = lint.issues.map(
    (i) => `${i.severity}: ${i.rule}: ${i.path}${i.detail ? ` (${i.detail})` : ""} - ${i.message}`,
  );
  lines.push(`${lint.errors} error(s), ${lint.warnings} warning(s)`);
  return lines.join("\n");
}

// Keep PageNode referenced for downstream consumers of the tree op types.
export type { PageNode };
