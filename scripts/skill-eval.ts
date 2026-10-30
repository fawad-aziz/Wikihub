// M20: skill-eval - replays the scripted tasks of the three skills
// (skills/wiki-read, wiki-create, wiki-update) against a temp copy of
// fixtures/sample-wiki. Each task performs the exact CLI invocations the
// skill prescribes, in order. The eval log records every invocation and
// every file a commit touched; a write outside the wiki folder fails the
// run. Run with: pnpm skill-eval
import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "../packages/cli/src/main.js";
import { captureIo } from "../packages/cli/src/output.js";

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = join(here, "..", "fixtures", "sample-wiki");
const SKILLS = join(here, "..", "skills");
const AUTHOR = {
  WIKIHUB_AUTHOR_NAME: "Eval Skill",
  WIKIHUB_AUTHOR_EMAIL: "skill-eval@wikihub.local",
};

const log: string[] = [];
const failures: string[] = [];
const writes: string[] = [];

function note(line: string): void {
  log.push(line);
}

function check(task: string, ok: boolean, what: string): void {
  note(`  [${ok ? "ok" : "FAIL"}] ${what}`);
  if (!ok) failures.push(`${task}: ${what}`);
}

function git(root: string, ...args: string[]): string {
  return execFileSync("git", ["-C", root, ...args], {
    encoding: "utf8",
    stdio: ["pipe", "pipe", "pipe"],
  });
}

interface CliResult {
  code: number;
  json: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
}

/** Runs one CLI invocation the way a skill would, and logs it. */
async function cli(task: string, repo: string, args: string[]): Promise<CliResult> {
  note(`$ wikihub ${args.join(" ")}`);
  const { io, out } = captureIo();
  const code = await run(args, io, { WIKIHUB_REPO: repo, ...AUTHOR });
  const text = out.join("\n").trim();
  if (text === "") return { code, json: null, error: null };
  const parsed = JSON.parse(text) as Record<string, unknown>;
  return parsed.error !== undefined
    ? { code, json: null, error: parsed }
    : { code, json: parsed, error: null };
}

/** Verifies every file a commit touched stays inside the wiki folder. */
function commitFiles(task: string, repo: string, commit: string): void {
  const names = git(repo, "show", "--name-only", "--format=", commit)
    .split("\n")
    .map((n) => n.trim())
    .filter(Boolean);
  for (const name of names) {
    writes.push(name);
    const inside = !name.startsWith("/") && !name.startsWith("..") && !name.startsWith(".git");
    check(task, inside, `commit ${commit.slice(0, 7)} writes "${name}" inside the wiki folder`);
  }
  const dirty = git(repo, "status", "--porcelain").trim();
  check(task, dirty === "", "working tree clean (no stray files outside a commit)");
}

function commitMessageHasTrailer(task: string, repo: string, commit: string): void {
  const body = git(repo, "log", "-1", "--format=%B", commit).trim();
  const subject = git(repo, "log", "-1", "--format=%s", commit).trim();
  check(task, subject.includes("(for: Alice)"), "commit subject names the requesting user");
  check(
    task,
    body.endsWith("Agent: wikihub-skill"),
    "commit ends with the Agent: wikihub-skill trailer",
  );
}

async function taskRead(repo: string): Promise<void> {
  const task = "wiki-read";
  note(`== ${task}: read a nested page ==`);
  const tree = await cli(task, repo, ["tree", "--json"]);
  check(task, tree.code === 0 && tree.json !== null, "tree lists the pages");
  const nested = await cli(task, repo, ["read", "Setup-Guide/Windows", "--json"]);
  check(
    task,
    nested.code === 0 && nested.json?.path === "Setup-Guide/Windows",
    "read by path returns the nested page",
  );
  const content = nested.json?.content;
  check(
    task,
    typeof content === "string" && content.includes("Windows"),
    "content is the page markdown",
  );
  const byTitle = await cli(task, repo, ["read", "Meetings", "--json"]);
  check(
    task,
    byTitle.code === 0 && byTitle.json?.path === "Team-Handbook/Meetings",
    "read by title disambiguates the nested page",
  );
  const missing = await cli(task, repo, ["read", "No-Such-Page", "--json"]);
  check(
    task,
    missing.code === 1 && missing.error?.error === "not_found",
    "unknown page exits 1 with not_found",
  );
}

async function taskCreate(repo: string, tmp: string): Promise<void> {
  const task = "wiki-create";
  note(`== ${task}: create a page under a chosen parent ==`);
  const tree = await cli(task, repo, ["tree", "--json"]);
  check(task, tree.code === 0 && tree.json !== null, "tree first, to choose the parent");
  const content = join(tmp, "release-process.md");
  writeFileSync(content, "# Release Process\n\n1. Freeze the branch\n2. Tag the release\n");
  const res = await cli(task, repo, [
    "create",
    "--parent",
    "Team-Handbook",
    "--title",
    "Release Process",
    "--content-file",
    content,
    "--message",
    'Create page "Release Process" (for: Alice)\nAgent: wikihub-skill',
    "--json",
  ]);
  check(task, res.code === 0 && res.json !== null, "create exits 0");
  check(
    task,
    res.json?.path === "Team-Handbook/Release-Process",
    "page lands under the chosen parent",
  );
  const commit = res.json?.commit;
  check(task, typeof commit === "string" && commit.length > 0, "create reports a commit");
  if (typeof commit === "string") {
    commitMessageHasTrailer(task, repo, commit);
    commitFiles(task, repo, commit);
  }
  const bad = await cli(task, repo, [
    "create",
    "--parent",
    "Team-Handbook",
    "--title",
    "Bad/Title",
    "--content-file",
    content,
    "--json",
  ]);
  check(
    task,
    bad.code === 3 && bad.error?.error === "invalid_title",
    "a path-separator title exits 3 with invalid_title",
  );
  const dup = await cli(task, repo, [
    "create",
    "--parent",
    "Team-Handbook",
    "--title",
    "Release Process",
    "--content-file",
    content,
    "--json",
  ]);
  check(
    task,
    dup.code === 2 && dup.error?.error === "conflict",
    "overwriting an existing page exits 2 with conflict",
  );
}

async function taskUpdate(repo: string, tmp: string): Promise<void> {
  const task = "wiki-update";
  note(`== ${task}: update one paragraph, stale sha, recover ==`);
  const first = await cli(task, repo, ["read", "FAQ", "--json"]);
  const original = first.json?.content;
  check(
    task,
    first.code === 0 && typeof first.json?.sha === "string" && typeof original === "string",
    "read first, and keep the returned sha",
  );
  const sha = first.json?.sha as string;
  // A concurrent writer edits the same page, which makes sha stale.
  const concFile = join(tmp, "faq-concurrent.md");
  writeFileSync(concFile, `${original}\n## New section\n\nAdded concurrently.\n`);
  const conc = await cli(task, repo, [
    "update",
    "FAQ",
    "--content-file",
    concFile,
    "--if-sha",
    sha,
    "--json",
  ]);
  check(task, conc.code === 0, "the concurrent edit lands first");
  if (typeof conc.json?.commit === "string") commitFiles(task, repo, conc.json.commit as string);
  // My edit still carries the stale sha: change one paragraph only.
  const staleFile = join(tmp, "faq-stale.md");
  writeFileSync(
    staleFile,
    original.replace("Yes, inside a sanitize allowlist:", "Yes, inside the sanitiser allowlist:"),
  );
  const stale = await cli(task, repo, [
    "update",
    "FAQ",
    "--content-file",
    staleFile,
    "--if-sha",
    sha,
    "--json",
  ]);
  check(
    task,
    stale.code === 2 && stale.error?.error === "conflict",
    "the stale sha exits 2 with conflict",
  );
  const conflictSha = (stale.error?.details as Record<string, unknown> | undefined)?.currentSha;
  check(task, typeof conflictSha === "string", "the conflict carries the current sha");
  // Recover: re-read, redo the paragraph on the fresh content, retry.
  const fresh = await cli(task, repo, ["read", "FAQ", "--json"]);
  check(
    task,
    fresh.code === 0 && fresh.json?.sha === conflictSha,
    "re-reading returns exactly the sha the conflict reported",
  );
  const fixedFile = join(tmp, "faq-fixed.md");
  writeFileSync(
    fixedFile,
    (fresh.json?.content as string).replace(
      "Yes, inside a sanitize allowlist:",
      "Yes, inside the sanitiser allowlist:",
    ),
  );
  const retry = await cli(task, repo, [
    "update",
    "FAQ",
    "--content-file",
    fixedFile,
    "--if-sha",
    fresh.json?.sha as string,
    "--message",
    'Update page "FAQ" (for: Alice)\nAgent: wikihub-skill',
    "--json",
  ]);
  check(task, retry.code === 0 && retry.json !== null, "the retry with the fresh sha exits 0");
  if (typeof retry.json?.commit === "string") {
    commitMessageHasTrailer(task, repo, retry.json.commit as string);
    commitFiles(task, repo, retry.json.commit as string);
  }
  const final = await cli(task, repo, ["read", "FAQ", "--json"]);
  const finalContent = final.json?.content as string;
  check(task, finalContent.includes("sanitiser allowlist"), "the paragraph change is in place");
  check(
    task,
    finalContent.includes("Added concurrently."),
    "the concurrent edit was not clobbered",
  );
  check(task, finalContent.includes("Can I paste HTML?"), "the rest of the page is untouched");
}

function taskSkillFiles(): void {
  const task = "skill-files";
  note(`== ${task}: the three SKILL.md files are in place ==`);
  const contents = new Map<string, string>();
  for (const dir of ["wiki-read", "wiki-create", "wiki-update"]) {
    const file = join(SKILLS, dir, "SKILL.md");
    let content: string;
    try {
      content = readFileSync(file, "utf8");
    } catch {
      check(task, false, `${dir}/SKILL.md exists`);
      continue;
    }
    contents.set(dir, content);
    const fm = content.match(/^---\n([\s\S]*?)\n---/);
    const front = fm?.[1] ?? "";
    check(task, front.startsWith(`name: ${dir}`), "frontmatter names the skill");
    check(task, /description: \S/.test(front), "frontmatter has a description");
    for (const section of [
      "## When to use",
      "## Procedure",
      "## Examples",
      "## Failure handling",
    ]) {
      check(task, content.includes(section), `has a "${section.slice(3)}" section`);
    }
    for (const code of ["not_found", "conflict", "invalid_title"]) {
      check(task, content.includes(code), "failure handling covers " + code);
    }
  }
  for (const dir of ["wiki-create", "wiki-update"]) {
    const content = contents.get(dir);
    if (content === undefined) continue;
    check(task, content.includes("--pr"), `${dir} documents the PR-mode safety default`);
    check(task, content.includes("Agent: wikihub-skill"), `${dir} documents the commit trailer`);
  }
}

async function main(): Promise<void> {
  const tmp = mkdtempSync(join(tmpdir(), "wikihub-skill-eval-"));
  const repo = join(tmp, "wiki");
  cpSync(FIXTURE, repo, { recursive: true });
  git(repo, "init", "-b", "main");
  git(repo, "config", "user.name", "Seed");
  git(repo, "config", "user.email", "seed@x.io");
  git(repo, "add", "-A");
  git(repo, "commit", "-m", "Import sample wiki");
  note(`fixture: ${repo}`);
  try {
    taskSkillFiles();
    await taskRead(repo);
    await taskCreate(repo, tmp);
    await taskUpdate(repo, tmp);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  const outside = writes.filter(
    (name) => name.startsWith("/") || name.startsWith("..") || name.startsWith(".git"),
  );
  note(
    `commits touched ${writes.length} file(s); outside the wiki folder: ${outside.length === 0 ? "none" : outside.join(", ")}`,
  );
  console.log(log.join("\n"));
  if (failures.length > 0 || outside.length > 0) {
    console.error(
      `\nFAIL: ${failures.length} failed check(s), ${outside.length} write(s) outside the wiki folder`,
    );
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }
  console.log(
    "\nPASS: all scripted tasks completed end to end; every write stayed inside the wiki folder.",
  );
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
