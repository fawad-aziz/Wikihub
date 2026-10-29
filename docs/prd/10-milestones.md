# PRD - Section 10

10. Milestones
The plan is 24 small milestones in five phases. Each one is sized to be built in a single local-
AI session: one package or one feature, a short list of files to load, and acceptance checks
that are commands.
Size key: S is up to about 300 lines of new code, M up to about 800. Anything bigger was
split.
IDMilestoneSizeDepends onCovers
M0Scaffold and toolingSnoneNF-11, NF-13
M1Title and filename codecSM0Section 4 rules 3 and 5
M2.order and page treeMM1FR-01 logic, rule 2
M3Path safety and link utilitiesMM1NF-03, FR-06 logic
M4WikiStore interface and
LocalFsStore
MM2, M3Architecture rules
M5Markdown base pipeline and
sanitiser
MM0FR-02, NF-02
M6ADO Markdown extensionsMM5FR-02, section 4
M7CLI read side and lintMM4Section 6
M8CLI write sideMM4, M7FR-04, FR-06, FR-07
M9Web shell: tree and page viewMM4, M6FR-01, FR-02, FR-03
M10GitHubStoreMM4NF-01, architecture
rules
M11Entra sign-in and rolesMM9FR-10, NF-05
M12Create and edit UIMM8, M10,
M11
FR-04, FR-05, FR-13
M13Move, delete, reorder UIMM12FR-06, FR-07, FR-08
M14AttachmentsSM12FR-09
M15SearchMM9FR-11
M16History and diffSM9, M10FR-12
Every milestone follows the same shape: Load is what goes into the agent's context, Build
is the work, Done when is a list of checks the agent can run. Every milestone also ends
with pnpm verify green and one commit.
Phase A: Foundation (M0 to M4)
Pure logic and local storage, no network. This phase is the base for everything else, so it
gets the most tests.
M0: Scaffold and tooling
Load: sections 3 and 8 of this PRD.
Build: pnpm workspace with the packages in section 3 as empty shells. Strict
tsconfig, ESLint, Prettier, Vitest. A root pnpm verify script (lint, typecheck, test).
AGENTS.md copying the working agreement from section 11. A GitHub Actions
workflow running pnpm verify. Add fixtures/sample-wiki/ with 15 to 20 real or
realistic pages: nested pages, a title with a hyphen and one with a colon, .order files,
an attachment, a page using each Markdown feature in section 4.
Done when: pnpm install && pnpm verify passes on a clean clone. CI is green. The
fixture folder exists.
M1: Title and ﬁlename codec
Load: section 4 and fixtures/sample-wiki/.
Build: in packages/core: titleToFileName, fileNameToTitle, validateTitle.
Confirm the special-character table against the fixtures and write it into a comment
and a test table.
IDMilestoneSizeDepends onCovers
M17Navigation polish and backlinksSM9FR-21, FR-22
M18Importer: fetch and reportMM3, M8IM-01 to IM-04
M19Importer: transform, write, redirectsMM18, M10IM-05 to IM-09, FR-23
M20The three skillsSM8Section 6
M21Container and Azure infrastructureMM9Section 9
M22Webhooks, cache and observabilityMM10, M21NF-06, NF-08, NF-10
M23Hardening and cutover toolingMallNF-02, NF-09, IM-09
Done when: a table-driven test covers spaces, hyphens, %2D, each special character,
unicode, leading and trailing dots, and the length limit. A property test shows
fileNameToTitle(titleToFileName(t)) === t for 1,000 generated titles.
invalid_title errors carry a reason string.
M2: .order and page tree
Load: section 4 rules 1 and 2, core/src/codec.
Build: parseOrder, serializeOrder, and buildTree(files: string[], orders:
Record<string,string>) returning nested nodes with title, path, children.
insertIntoOrder, removeFromOrder, moveInOrder.
Done when: tests cover listed pages, unlisted pages sorting after, a name in .order
with no file, CRLF line endings, a trailing newline, and duplicate entries. buildTree run
on the file list of the sample wiki matches a stored snapshot.
M3: Path safety and link utilities
Load: section 4 and NF-03, core/src/codec.
Build: resolveWikiPath that rejects .., absolute paths and .git.
extractLinks(markdown) for relative, absolute-path, attachment and ?pageId= links.
rewriteLinks(markdown, fromPath, toPath) that updates links when a page moves.
Done when: tests include traversal attempts, links in code fences (left unchanged),
links with anchors, and a move that changes folder depth. A rewrite followed by the
inverse rewrite returns the original text.
M4: WikiStore interface and LocalFsStore
Load: section 3 design rules, core exports list.
Build: in packages/storage: the WikiStore interface (listFiles, readFile,
writeFiles as one atomic change set with a base SHA, deleteFiles, log), a
LocalFsStore using a plain Git repo on disk, and a reusable contract test suite that
any store must pass.
Done when: the contract suite passes for LocalFsStore, including a conflict when the
base SHA is stale, an atomic multi-file change where one failure leaves nothing written,
and author and message recorded in the Git log.
Phase B: Rendering and CLI (M5 to M8)
Markdown rendering and the command line, still on local storage. At the end of this phase
an agent can already read, create and update pages from a terminal.
M5: Markdown base pipeline and sanitiser
Load: section 4 Markdown table, NF-02.
Build: in packages/markdown: renderMarkdown(source, options) returning HTML
plus extracted headings, using remark and rehype with GitHub-flavoured Markdown,
YAML front matter kept, syntax-highlighted code, and an allowlist sanitiser.
Done when: golden-file tests pass for headings, tables, task lists, code fences and raw
HTML. An XSS test file with at least 20 payloads renders with no executable output.
Front matter survives a parse and serialize cycle.
M6: ADO Markdown extensions
Load: section 4 Markdown table, packages/markdown/src.
Build: plugins, one file each: [[_TOC_]], [[_TOSP_]] (takes a resolver function for
sub-pages), ::: mermaid blocks and mermaid fences (emit a placeholder element for
client rendering), image sizing =500x300, and $-math placeholders for client
rendering.
Done when: each plugin has its own golden test using a snippet from the fixture wiki.
Extensions inside code fences are left alone. Unknown syntax passes through
unchanged.
M7: CLI read side and lint
Load: section 6 CLI table, storage and core exports.
Build: packages/cli with tree, read (by path, title or page ID) and lint (naming,
.order consistency, broken links, missing attachments, orphan files). Stable JSON
output and error codes.
Done when: running each command with --json against fixtures/sample-wiki
matches stored snapshots. lint finds a planted broken link and a planted orphan.
Exit codes match the contract.
M8: CLI write side
Load: section 6, core link utilities, storage interface.
Build: create, update, move, delete. Each builds one change set (page file, .order,
rewritten links) and writes it as one commit. update requires --if-sha. Add --pr as
a flag that is accepted and reported as unsupported by LocalFsStore until M10.
Done when: end-to-end tests on a temp copy of the fixture wiki: create under a nested
parent, update with a stale SHA gives conflict, move rewrites inbound links in other
pages, delete of a parent lists its children. lint reports zero issues after each
operation. Every write is exactly one Git commit.
Checkpoint after M8: an agent could already drive the wiki through the CLI on local files.
Stop here and review before building the web app.
Phase C: Web app (M9 to M17)
The web app is built read-only first, then GitHub storage and sign-in, then editing. Each
step is usable on its own.
M9: Web shell: tree and page view
Load: sections 3 and 4, FR-01 to FR-03, core and markdown exports.
Build: Next.js App Router app in apps/web with a server-side WikiStore factory
(local store in dev). Routes: / redirects to the first page, /wiki/[...path] renders
the page. Sidebar tree, page content, 404 page. Client-side Mermaid and math
rendering.
Done when: the sample wiki browses correctly in the browser, including nested pages
and every Markdown feature. Component tests and one Playwright smoke test (open
home, click a child page, see its content) pass.
M10: GitHubStore
Load: section 3 design rules, storage interface and contract suite.
Build: a GitHubStore using a GitHub App installation token (Octokit). Reads use the
Git Trees and Blobs API with SHA-keyed caching. Writes use blobs, tree, commit and
ref update, or a new branch plus PR when pr is set. Map HTTP 409, 403 and 422 to the
store's error codes. Honour rate-limit headers.
Done when: the contract suite passes using recorded or mocked GitHub responses.
An optional live test runs only when GITHUB_TEST_REPO is set. A stale-SHA write
returns conflict.
M11: Entra sign-in and roles
Load: FR-10, NF-04, NF-05, apps/web layout.
Build: Auth.js (or MSAL) with Entra ID, session cookies, a getRole(session) function
mapping group IDs to roles from wikihub.config.json or environment settings, and a
server-side requireRole() guard used by every write route. A local dev bypass that is
refused when NODE_ENV=production.
Done when: unit tests cover role mapping and the guard. An unauthenticated request
to a page redirects to sign-in. A Reader calling a write route gets 403. The dev bypass
cannot be enabled in a production build.
M12: Create and edit UI
Load: FR-04, FR-05, FR-13, core and cli write code, apps/web/src/app/wiki.
Build: Edit and New Page screens: Markdown editor with side-by-side preview, title
validation, parent picker, save through server actions that call the same functions as
the CLI. On conflict, show the newer version beside the user's draft.
Done when: a Playwright test creates a page, edits it, and sees the change after reload,
with two commits in the store log authored as the signed-in user. A second session
saving with a stale SHA sees the conflict screen and loses nothing.
M13: Move, delete, reorder UI
Load: FR-06 to FR-08, core link rewriting, the tree component.
Build: Rename and move dialog (shows how many links will be rewritten before
confirming), delete dialog that lists sub-pages, drag-and-drop reorder in the tree
writing .order.
Done when: a Playwright test moves a page with inbound links and the links still
resolve. Reordering changes only the .order file in the commit. lint is clean after
each action.
M14: Attachments
Load: FR-09, section 4 rule 4, the editor component.
Build: paste and drop image upload into .attachments/ with a collision-safe name,
inserted as Markdown. Size limit and type allowlist configurable. Attachment served
through the same auth as pages.
Done when: a pasted image appears in the editor, preview and saved page. A
disallowed type and an oversized file are rejected with a clear message.
M15: Search
Load: FR-11, storage interface, core tree.
Build: a SearchIndex module with an in-process index over titles and content, rebuilt
per commit SHA, a /api/search route, and a search box with highlighted snippets.
The CLI search command uses the same module. The module also builds a link index
(each page to its outbound links) that M17 reuses for backlinks.
Done when: a test wiki returns the expected top result for 10 stored queries. Title
matches rank above body matches. A new commit changes results without restarting
the server.
M16: History and diff
Load: FR-12, storage log method.
Build: a History tab on each page listing commits (author, date, message), and a diff
view between two revisions.
Done when: a page edited three times shows three entries in order. The diff view
highlights added and removed lines. Revisions from before a rename are followed
through the rename.
M17: Navigation polish and backlinks
Load: FR-21, FR-22, core extractLinks.
Build: breadcrumbs, an on-page table of contents pane, and a backlinks list built from
the link index that M15 already computes.
Done when: backlinks on a fixture page match a stored expected list. Breadcrumbs are
correct for a page three levels deep.
Phase D: Importer and skills (M18 to M20)
These two can be built in parallel with Phase C once M8 is done, because they only need
core and the CLI.
M18: Importer: fetch and report
Load: section 7, IM-01 to IM-04, core codec and link utilities.
Build: wikihub import ado in dry-run mode: clone using an environment-provided
token, fetch the page ID map from the REST API, produce report.json and
report.md. Run a secret scan (gitleaks binary or a built-in pattern set) and include
findings.
Done when: run against a local fixture that imitates an ADO wiki repo (the REST API
calls are mocked), the report lists every planted problem: a broken link, an orphan file,
a case-collision, an over-long path, an unsupported syntax block and a fake token.
Nothing is written without --apply.
M19: Importer: transform, write, redirects
Load: section 7, IM-05 to IM-09, FR-23, storage interface.
Build: the transform step (@<GUID> mentions, #1234 references, pageId links), --
apply writing through WikiStore, history-preserving and --squash modes,
.mailmap support, redirects.json generation, and --delta mode. Add a /r route
in the web app that serves redirects.json.
Done when: a second --apply on unchanged input makes zero commits. After a trial
import, lint is clean. A request for an old ?pageId= URL lands on the correct new
page. Large files are flagged in the report.
M20: The three skills
Load: section 6, the final packages/cli help output.
Build: skills/wiki-read, skills/wiki-create, skills/wiki-update, each a
SKILL.md with frontmatter (name, description), a short procedure, the exact CLI calls,
2 or 3 worked examples, and failure handling for not_found, conflict and
invalid_title. Add a scripts/skill-eval script that replays scripted tasks against
the fixture wiki.
Done when: the scripted tasks pass end to end: read a nested page, create a page
under a chosen parent, update one paragraph with a stale SHA then recover. A skill
never produces a write outside the wiki folder in the eval log.
Phase E: Ship it (M21 to M23)
M21: Container and Azure infrastructure
Load: section 9, apps/web build output.
Build: multi-stage Dockerfile for apps/web, Bicep modules for Container Apps,
Container Registry, Key Vault, managed identity, Log Analytics and Application
Insights, dev and prod parameter files, GitHub Actions workflows with OIDC login for
build, push, deploy and smoke test. Write docs/runbook.md covering Entra app
registration, GitHub App creation and secret setup.
Done when: the container runs locally with the sample wiki. az deployment ...
what-if succeeds in CI. A merge to main deploys dev and the smoke test passes
against its URL. No secret appears in the repo or workflow files.
M22: Webhooks, cache and observability
Load: NF-06, NF-08, NF-10, GitHubStore and search code.
Build: /api/webhooks/github with signature verification that clears the SHA caches
and rebuilds the search index. Read-only fallback to cached content when GitHub is
unavailable. Structured logs, request IDs, Application Insights traces, and counters for
saves, conflicts and API rate-limit remaining.
Done when: a webhook with a bad signature is rejected. A simulated GitHub outage
serves cached pages and disables saving with a clear banner. A push to the repo makes
the new content visible without a restart. Counters appear in the test logger.
M23: Hardening and cutover tooling
Load: NF-02, NF-09, IM-09, the importer and web app entry points.
Build: an accessibility pass (axe checks in Playwright, keyboard-only walkthrough), a
security review checklist run (XSS corpus, path traversal, CSRF, role checks on every
write route), a load test at the NF-07 numbers, and a scheduled GitHub Action that
runs import ado --delta for the parallel-run period. Write docs/cutover.md: freeze
ADO, final delta, flip, redirects, validation checks.
Done when: axe reports no serious or critical issues on the main screens. The load test
meets NF-06. Every write route has a test proving a Reader is refused. A dry-run of the
cutover document on the pilot wiki succeeds.
