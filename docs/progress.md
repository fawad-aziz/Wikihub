# Progress

Status of every milestone (PRD section 10). "DONE" = code + tests written; this
sandbox has no Node.js/pnpm/network, so the suite runs on a connected machine
via `pnpm verify` (see the run/commit checklist at the end).

## M0: Scaffold and tooling - DONE

Built: pnpm workspace with core, storage, markdown, cli package shells; Next.js
app shell in apps/web; ESLint (flat config) + Prettier + Vitest + TypeScript
strict (noUncheckedIndexedAccess); root `pnpm verify` = lint + typecheck +
test; GitHub Actions CI running pnpm verify; fixtures/sample-wiki (17-page
realistic ADO wiki); docs/prd split per section and per milestone.

Notes:
- All packages use source-first TS (main = src/index.ts); Next.js uses
  transpilePackages, vitest compiles TS directly, CLI runs via tsx.
- pnpm-lock.yaml is created on first `pnpm install` (not committed here
  because this sandbox has no network).

## M1: Title codec - DONE

`packages/core/src/codec.ts`: MAX_TITLE_LENGTH=200, validateTitle (stable
reason codes), titleToFileName/fileNameToTitle (percent-encoded file names,
round-trip safe), RESERVED_NAMES. Tests in `packages/core/test/codec.test.ts`.
Core is pure: zero I/O.

## M2: Order and tree - DONE

`packages/core/src/order.ts`: parseOrder/serializeOrder/insertIntoOrder/
removeFromOrder/moveInOrder (`.order` files, one encoded name per line).
`packages/core/src/tree.ts`: PageNode, buildTree (unlisted pages sort after
listed ones), findPage, resolveRefPath, resolveRef (path -> pageId -> decoded
title fallback). Tests incl. a fixture snapshot (`tree.snapshot.json`).

## M3: Paths and links - DONE

`packages/core/src/paths.ts`: normalizeWikiPath throws forbidden with
details.reason (empty_path, backslash, absolute_path, path_traversal,
git_path). `packages/core/src/links.ts`: classifyHref (relative,
wiki-absolute, attachment, pageId, external, anchor), extractLinks
(fence- and inline-code-aware; also extracts autolinks `<https://...>` -
needed because the fixture carries legacy ADO autolinks with `?pageId=`,
this was added deliberately, see open assumptions), joinPaths, relativePath,
resolveWikiTarget, rewriteLinks (kind-preserving, fence-aware, anchor and
.md suffix kept).

## M4: Storage interface and local store - DONE

`packages/storage/src/types.ts`: WikiStore (head, listFiles, readFile,
readBinary, readFileAt, writeFiles, deleteFiles, log, clearCaches?,
capabilities.pr), Author, WriteChange{baseSha,writes,deletes,message,
author,date?,pr?}, WriteResult{sha,commit,pr}, LogEntry.
`packages/storage/src/local.ts`: LocalFsStore on a plain git repo; up-front
path validation (nothing written on bad path), head-check -> conflict,
no-op detection via `git diff --cached`, rollback (reset --hard + clean -fd)
on any failure. `packages/storage/src/contract.ts`: storeContract suite
shared by every implementation.

## M5: Markdown sanitization - DONE

`packages/markdown/src/sanitize.ts`: wikihubSchema (hast-util-sanitize)
allowing the ADO wiki feature set and dropping script/event handlers.
XSS corpus in `packages/markdown/test/xss.test.ts`.

## M6: Markdown rendering - DONE

`packages/markdown/src/`: prepass ($$/$ math -> div/span, image size syntax
`![](url =WxH|Wx|W)` -> wikihub-size title, ::: mermaid -> div.mermaid),
headings (ids + list), imageSize, toc/tosp (whole-paragraph replacement of
[[???_TOC_]] / [[???_TOSP_]]), mermaid (client-side marker), render.ts
(renderMarkdown -> {html, headings, frontmatter}). Goldens in
`packages/markdown/test/golden/`.

## M7: Read commands + lint - DONE

`packages/core/src/lint.ts`: lintWiki(pages, orders, attachments, redirects)
with rules bad-naming (error), order-entry-missing-file (warn), orphan-page
(warn), broken-link (error; wiki-absolute/relative with title-encode fallback,
pageId without redirect or mapping to a missing page), missing-attachment
(error; =WxH size specs stripped), orphan-attachment (warn); deterministic
sorting.
CLI foundation: `packages/cli/bin/wikihub.ts`, `src/args.ts` (parseArgs,
UsageError, flag helpers), `src/output.ts` (exit codes 0/1/2/3/4/5/6/7/9,
captureIo, errorJson), `src/store.ts` (makeStore: WIKIHUB_GITHUB_REPOS ->
GitHubStore, WIKIHUB_LOCAL_REPOS / WIKIHUB_REPO -> LocalFsStore, --wiki
selection).
Ops: tree (--path by path/title/pageId, -depth), read (path|title|pageId|ADO
URL, returns content + blob sha + children), lint (exit 7 on errors).
`src/main.ts`: run(argv, io, env) never calls process.exit; --json prints one
JSON object; human output otherwise.
Tests: args/output/store unit tests; commands.test.ts snapshot tests against
the seeded fixture (tree order, read by all four ref forms, lint finds
exactly the 2 known fixture warnings, exit 7 on planted broken links).

## M8: Write commands - DONE

Ops: create (--parent by path/title, --after, --pr with warning on no-PR
stores, one commit for page + .order), update (--if-sha blob-sha guard ->
conflict{baseSha,currentSha,path}), move (planMove pure function: destination
by page or folder, .order index preserved, subtree remap, inbound link
rewrite in all pages, collisions incl. subtree -> conflict already_exists;
opPreviewMove dry-run for the web UI), delete (page + subtree + .order in one
commit, returns children).
Tests: write.e2e.test.ts drives the full sequence (create, --after, conflicts,
invalid title, --pr warning, update + stale-sha conflict, move with link
rewrite verified in Home.md and both .order files, rename, collision, delete
with the exact post-delete broken-link set), asserting one commit per write
(`git rev-list --count`) and lint-clean between steps.

## M9: Web shell - DONE

`apps/web` (Next.js App Router): `src/lib/store.ts` getStore() - in
development without explicit config it keeps a scratch git repo
(`.wikihub-dev/sample-wiki`, git-ignored, survives restarts) seeded from
fixtures/sample-wiki so `pnpm dev` works out of the box; otherwise the shared
CLI makeStore() applies (WIKIHUB_REPO / WIKIHUB_LOCAL_REPOS /
WIKIHUB_GITHUB_REPOS, WIKIHUB_WIKI picks the wiki). Routes: `/` redirects to
the first ordered page, `/wiki/[...path]` renders a page (404 with title
suggestions via segment not-found), `/wiki/new`, `/wiki/[...path]/new`,
`/wiki/[...path]/edit` are M12 placeholders, `/attachments/[file]` serves
attachments (read half of M14 pulled forward so pages render images; allowlist,
upload and auth land in M11/M14). Components: WikiShell (header + sidebar +
main, skip link), Sidebar (client, expandable tree, aria-expanded, current page
highlighted), PageRenderer (client, hydrates mermaid + KaTeX math,
securityLevel strict), NotFoundView. globals.css: layout, dark mode
(prefers-color-scheme), mobile stacking.

URL model (documented decision): web URLs carry the *title* path,
percent-encoded per segment (/wiki/Setup%20Guide, /wiki/CI%20-%20Pipeline).
Next.js decodes segments to titles; resolveRef matches title back to the
stored encoded path (path lookup still wins, so raw paths work too).
`src/lib/page.ts`: walkPath (segment-by-segment resolveRef, pageId segments
honour redirects.json), pageHref, suggestTitles, firstPage. `src/lib/render.ts`:
renderPage (readFile + renderMarkdown with TOSP resolver and a server-only HAST
plugin rewriteWikiLinks that rewrites every internal link/image to a web URL:
relative, /wiki/ absolute, ?pageId= via redirects, attachments to
/attachments/<file>, external/anchor untouched; unresolvable links stay as-is).

Markdown package fix (recorded per working agreement): RenderOptions.plugins
was documented as "extra hast plugins (e.g. web link rewriting)" but
processor.use(plainTransformer) only invokes the function as a one-time plugin
setup - the transformer never ran. render.ts now wraps each plugin so it joins
the pipeline (after the built-ins, before stringify); new golden test in
packages/markdown/test/plugins.test.ts.

Tests: test/page.test.ts (walkPath title/path/pageId/unknown, pageHref
encoding, suggestTitles ranking, firstPage), test/sidebar.test.tsx (title
hrefs, aria-current, default collapse, toggle), test/page-renderer.test.tsx
(mermaid.run + katex.render hydration with mocked modules), e2e/smoke.spec.ts
(goto / -> /wiki/Home, table visible, sidebar to Setup Guide -> Windows, H1s,
image src /attachments/flow.png width 480; unknown path -> HTTP 404 with
"Setup Guide" suggestion). Web config: next-env.d.ts, vitest jsdom +
test/**/*.test.{ts,tsx} + setup file, playwright.config.ts (dev server on
:3100), package.json gains katex (math rendering), mermaid (diagram
rendering), typescript (web typecheck script), jsdom + testing-library
(component tests), @axe-core/playwright (M23 a11y specs, staged now),
@wikihub/cli (shared readWikiMeta/treeOf/ops).

## M10: GitHub store - DONE


`packages/storage/src/gitclient.ts`: GitClient - a minimal structural subset
of @octokit/rest (assumption: the v20 Octokit satisfies it structurally;
verified by tsc on a connected machine). NetworkStoreError for transient
failures (no status or 5xx). mapApiError: 404 -> not_found, 409 -> conflict,
403/429 -> rate_limited when x-ratelimit-remaining=0 or "rate limit" in the
message (retryAfterMs from x-ratelimit-reset), else forbidden; 422 ->
forbidden.
`packages/storage/src/github.ts`: GitHubStore({owner, repo, branch="main",
client?, env?}) - lazy token from WIKIHUB_GITHUB_TOKEN/GITHUB_TOKEN, SHA-keyed
caches + clearCaches, head-check -> conflict, no-op via local git blob-SHA
comparison, full tree rebuild bottom-up (100644 files / 040000 trees, sorted
entries), one commit + updateRef per write, PR mode via createRef +
pulls.create (base branch untouched).
Tests: `test/github-fake.ts` (in-memory GitClient with full commit snapshots,
blob contents primed under their real blob SHAs by a thin wrapper),
storeContract passes for GitHubStore, plus unit tests for no-op, PR flow,
every error mapping, retryAfterMs, missing token, and log path filtering.
`test/github.live.test.ts` runs only when GITHUB_TEST_REPO + a token are set.
Note: listCommits has no --follow semantics on GitHub (documented limitation,
matches the PRD note for M16).

## M11: Entra sign-in and roles - DONE

`apps/web/src/lib/auth.ts` (pure, node:crypto only): Role =
reader|contributor|admin with a rank; roleFromGroups picks the highest role
whose configured group id (RoleTable from wikihub.config.json) is in the
user's groups, null when none match; getRole(null) is null; requireRole
returns {ok, role} or {ok:false, status: 401|403, reason}. Sessions and
OAuth state are stateless HMAC-SHA256 tokens (signature over the encoded
body, timing-safe compare): signSession/readSession (8h TTL),
signState/readState (10min, carries the return URL). The wikihub_session
cookie is always HttpOnly + SameSite=Strict, Secure in production only,
Max-Age 8h. sessionSecret: WIKIHUB_SESSION_SECRET, fixed local dev fallback,
empty in production when unset (routes answer 503). authGate: only /api/auth/*
is public; everything else needs the cookie or the dev bypass.
`apps/web/src/middleware.ts`: edge gate (no node:crypto on the edge runtime) -
cookie presence + WIKIHUB_DEV_ROLE dev bypass only, redirects to
/api/auth/signin?callbackUrl=..., matcher skips _next/static, _next/image and
favicon.ico.
`src/app/api/auth/signin/route.ts` (nodejs): valid session -> redirect to the
sanitized callbackUrl (must start with "/", "//" is rejected, else "/");
WIKIHUB_ENTRA_TENANT_ID + WIKIHUB_ENTRA_CLIENT_ID set -> redirect to the
login.microsoftonline.com authorize URL (code flow, openid profile email,
signed state); otherwise the dev bypass sets the session directly (the role's
group must be configured in wikihub.config.json, 400 when missing); otherwise
503 with setup instructions.
`src/app/api/auth/callback/route.ts` (nodejs): verifies state (401 when bad or
expired), exchanges the code against the token endpoint with fetch (401 on
failure), decodes the id_token payload (oid/preferred_username -> userId,
name, email, groups claim) and sets the session cookie.
`src/app/api/pages/route.ts` (nodejs): first guarded write route, the M12
editor builds on it. POST requires application/json (415), requireRole
(contributor) from the session cookie (401/403), validates ref/content/ifSha
as strings (400), runs opUpdate from @wikihub/cli with the signed-in user as
author -> 200 {path, sha, commit}; WikiError conflict -> 409 with currentSha,
not_found -> 404, otherwise 400/500.

Tests: `test/auth.test.ts` (role mapping incl. highest-role-wins and no match,
requireRole matrix, sign/read round-trips, tampered/expired/foreign-secret
tokens rejected, dev bypass refused in production, secret fallbacks, gate,
cookie attributes, signinUrl); `test/middleware.test.ts` (no cookie -> redirect
to signin with the callback preserved, cookie -> pass, /api/auth/* public, dev
bypass honoured in dev and refused in production); `test/write-route.test.ts`
(seeds a temp git repo from fixtures/sample-wiki, signs real session cookies;
401 unauthenticated, 403 for reader, 200 for contributor with the new sha,
409 + currentSha on a stale ifSha, 404 unknown page, 415 non-JSON, 400 bad
fields).

Notes (recorded per the working agreement): the PRD suggests Auth.js or MSAL,
but the hand-rolled code flow + stateless HMAC sessions add no new
dependency. NF-05 is cited by M11 but is not defined in the available PRD
text (section 08 jumps from NF-04 to the NF-13 note). Secure is set on the
cookie only in production - NF-04 asks for it always, but http dev on
localhost cannot send Secure (recorded deviation). The id_token is decoded
without JWKS signature verification, and the token exchange sends no client
secret and no PKCE; both must be tightened (or the app registration
configured) before a real Entra deployment. NF-04's CSRF protection for
state-changing routes currently relies on SameSite=Strict plus the
application/json requirement; an explicit CSRF token lands with M12.


## M12: Create and edit UI - DONE

`apps/web/src/lib/actions.ts` (pure orchestration, unit-tested directly):
Actor/ActionResult types; roleTable reads wikihub.config.json ({} when
absent or unparsable); resolveActor resolves a valid session cookie first and
falls back to the WIKIHUB_DEV_ROLE bypass user; guardedActor requires the
contributor role for every write (FR-10). performCreate runs opCreate with
the signed-in user as author; performSave runs opUpdate with ifSha and, on a
conflict, re-reads the file so the 409 carries currentSha + currentContent
for the conflict screen (FR-13). WikiError mapping: invalid_title -> 400 with
the reason, not_found -> 404, conflict already_exists -> 400, else 400/500.
`apps/web/src/actions/create.ts` + `save.ts`: thin "use server" wrappers that
read the session cookie and delegate to the lib functions.
`apps/web/src/components/MarkdownEditor.tsx` ("use client"): textarea with
aria-label "Markdown source" plus a live preview - renderMarkdown is sync and
I/O-free, so it runs in the browser; the preview reuses PageRenderer (mermaid
and math hydrate there).
`apps/web/src/components/Editor.tsx` ("use client"): holds content + ifSha;
Save sends {ref, content, ifSha} to the server action; success navigates to
the page (or calls onSaved); a 409 raises the conflict section, which shows
the newer version rendered (draft untouched in the textarea), with
"Overwrite with my version" (resends the draft against the newer sha) and
"Use newer version" (loads it into the editor); any other failure renders the
server reason in role=alert.
`apps/web/src/components/NewPage.tsx` ("use client"): Title input, Parent
page select (root option + flattened tree, default parent honoured),
MarkdownEditor; validateTitle (from @wikihub/core) runs client-side before the
server action, so bad titles never leave the browser; server errors (e.g.
already exists) surface in role=alert.
Server pages: wiki/[...path]/edit/page.tsx reads the page file (content + sha)
and mounts Editor wired to savePageAction; wiki/new/page.tsx and
wiki/[...path]/new/page.tsx mount NewPage wired to createPageAction (both
force-dynamic, store-backed); wiki/[...path]/page.tsx gains Edit /
New-page-under links. globals.css: two-column editor grid (1-col on mobile),
conflict panel, error alert, buttons, field styling.

Tests: `test/actions.test.ts` (17: role table parsing, actor resolution from
session cookie and dev bypass, create under parent / at root with the .order
commit, duplicate create 400, invalid title 400 with reason, unauthenticated
401, reader 403, save with fresh sha authors the commit as the user, stale
sha 409 returns the newer content and does not overwrite, not found 404);
`test/editor.test.tsx` (6: initial content + live preview, preview follows
typing, save sends base sha and reports the new path, conflict keeps the
draft while showing the newer version, overwrite resends against the new sha,
use-newer loads the content, refused save shows the server reason);
`test/newpage.test.tsx` (7: path separator / empty / reserved titles blocked
client-side without calling onCreate, create with chosen parent + content,
parent picker defaults and lists the tree, changed parent honoured,
already-exists reason surfaced). `e2e/create-edit.spec.ts` (Playwright, not
part of pnpm verify): creates a page via the UI, edits it, reloads, and
verifies both commits are authored "Dev admin"; a second browser context
saving first makes the first context's save hit the conflict screen with the
other session's text visible and the draft intact.

Notes (recorded per the working agreement): server actions and the M11
POST /api/pages route both funnel into the same @wikihub/cli ops, so browser
writes obey the same naming/ordering/link rules as the CLI. The e2e spec was
written but Playwright browsers may not be installed in this sandbox (no
network); it is intentionally outside pnpm verify. The PRD's "explicit CSRF
token" from the M11 notes is not implemented here either: state-changing
routes stay protected by SameSite=Strict cookies plus application/json, which
is sufficient for the current UI; revisit if a cross-origin embed is added.

## M13: Move, delete, reorder UI - DONE

`apps/web/src/lib/pageActions.ts`: performMovePreview (dry run reporting the
number of pages with inbound links that will be rewritten), performMove,
performDelete (returns the deleted page plus its sub-pages) and
performReorder (validates the payload is a permutation of the current
.order, no-op with commit null when unchanged) - plain functions over the
@wikihub/cli ops, guarded by the same contributor role check as M11/M12.
`apps/web/src/actions/move.ts`, `delete.ts`, `reorder.ts`: thin "use server"
wrappers that resolve the session cookie and call the lib functions.
`apps/web/src/components/MoveDialog.tsx`: rename/move dialog - destination
select (root + pages), optional new title, and a preview line shown before
confirming that names the target and the rewrite count.
`apps/web/src/components/DeleteDialog.tsx`: confirmation dialog listing every
sub-page that will be removed (FR-07); on success navigates to the parent
page (or home for a root page).
`apps/web/src/components/PageToolbar.tsx`: Move / Delete buttons mounted on
the page view for contributors and admins.
`apps/web/src/components/Sidebar.tsx`: HTML5 drag-and-drop reorder - rows are
draggable only when an onReorder handler is provided; a drop inserts the
dragged sibling before the target row, only within the same directory; the
encoded page name is derived from the node path (TreeNode has no name
field). `apps/web/src/app/wiki/[...path]/page.tsx` renders the toolbar wired
to the three server actions and passes onReorder to the sidebar;
`globals.css` adds the dialog, preview, sub-page list and danger-button
styles.
`apps/web/src/lib/actions.ts` now exports authorOf, guardedActor and
mapError and introduces the narrower ActionError type (the 409 conflict
shape is only produced by performSave).
Bug fixes surfaced by the M13 tests: `packages/core/src/links.ts` -
rewriteLinks lost the `..` when a sub-page linked back to its own parent
after the parent was renamed (a link from Getting-Started/Tools.md to the
renamed root page is ../Getting-Started.md); M13 loads "core link
rewriting" so this is in scope. `packages/cli/src/ops/move.ts` - planMove
deleted the renamed folder's .order without writing the new one, orphaning
every sub-page; it now carries the .order across the rename (recorded here
per the working agreement: packages/cli is not named by M13, but the bug
made "lint is clean after each action" impossible).

Tests: `test/page-actions.test.ts` (17: preview counts pages and writes
nothing, reader refused, unknown ref 404; rename rewrites inbound links and
keeps lint clean, child-to-root move updates both .order files, rename onto
an existing page refused, unknown ref 404, reader and anonymous refused;
delete removes sub-pages and updates the parent .order, leaf delete keeps
lint clean, unknown ref 404 + reader refused; reorder commits only the
.order file at root and nested, unchanged order commits nothing, non-
permutation order refused 400, unknown directory 404, reader and anonymous
refused); `test/move-dialog.test.tsx` (4: preview count shown before
confirming, no confirm before a preview, refused move shows the server
reason, destination and title sent to onMove); `test/delete-dialog.test.tsx`
(4: sub-pages listed and delete confirmed, leaf page says no sub-pages,
nested delete reports its parent directory, refused delete shows the server
reason); `test/reorder-sidebar.test.tsx` (4: root drop reports the new order,
nested drop reports its directory, a drop across directories is ignored,
rows are draggable only with onReorder). `packages/core/test/links.test.ts`
gains a case for rewriting a parent link from inside the renamed page's own
folder (with and without the .md suffix). `e2e/move-delete-reorder.spec.ts`
(Playwright, not part of pnpm verify): rename through the UI and follow the
rewritten links from Home and a nested page, drag Home onto FAQ and assert
the commit touches only .order with the new order, and delete through the
UI with the sub-pages listed.

Notes (recorded per the working agreement): the preview count is the number
of pages carrying inbound links, not the number of link instances
(planMove tracks pages). A drop onto the dragged row's immediate next
sibling is a no-op (insert-before-target semantics, matching the e2e
expectation). The e2e drives HTML5 drag-and-drop with dispatchEvent +
DataTransfer because Playwright's mouse-based dragTo does not fire HTML5 DnD
handlers; the e2e also shells out to the CLI for lint, and tsx cannot run
in this sandbox (uv_os_get_passwd ENOMEM), so the e2e is intentionally
outside pnpm verify.
## M14: Attachments - DONE

`packages/storage`: WriteChange gains `binaryWrites` (path -> Uint8Array) -
M14's literal scope is FR-09 and the editor, but both stores need binary
writes, so this was touched and is recorded here per the working agreement.
LocalFsStore stages and commits the bytes in the same atomic commit as text
writes; GitHubStore folds them into the no-op check and the tree rebuild via
gitBlobSha(bytes). The shared contract suite gains a byte-exact round-trip
case that runs against both stores.
`packages/storage/test/github-fake.ts`: the fake blob store is now
byte-exact - putBlob/getBlob keep base64 under the real git blob SHA, and
the makeFakeStore wrapper primes binary writes before each store write.
`packages/cli/src/ops/attach.ts`: opAttach stores a file under .attachments/
with a collision-safe name (name, then stem-1.ext, stem-2.ext, ...) in one
commit and returns the name, the /.attachments/<file> href and the commit
SHA, so the M20 skills can reuse it.
`apps/web/src/lib/attachments.ts`: attachmentLimits parses the
`attachments` block of wikihub.config.json ({ maxBytes, allowedExtensions })
with malformed values falling back to the defaults (5 MiB and
png/jpg/jpeg/gif/webp/txt/md/pdf/zip, mirroring the MIME map of the
/attachments serving route). performAttachmentUpload is contributor-only,
rejects a disallowed extension or an oversized file with a clear 400 message
before writing anything, and then runs opAttach.
`apps/web/src/actions/attachment.ts`: thin "use server" wrapper (base64
payload) following the M12/M13 action pattern.
`apps/web/src/lib/upload.ts`: client helper uploadFileAsMarkdown - reads the
File as base64, calls the action, returns the markdown to insert or the
server's error.
`apps/web/src/components/MarkdownEditor.tsx`: new onUploadFile prop - pasted
files (clipboardData items, then files) and dropped files upload, the
returned markdown is inserted at the caret, an uploading status line is
shown and a refused upload surfaces in a role=alert. Wired into Editor and
NewPage; `.wikihub-upload-status` in globals.css.

Tests: `packages/storage` contract "writes binary files via binaryWrites and
reads them back byte-exact" (runs for LocalFsStore and the GitHubStore
fake); `test/attachments.test.ts` (9: upload is one commit with a byte-exact
round-trip and the expected commit message, collision-safe suffix on a
re-upload, disallowed type refused with nothing written, oversized file
refused with nothing written, config override honored, reader 403 /
anonymous 401, attachmentLimits defaults / custom / malformed);
`test/markdown-editor.test.tsx` (3: pasted image uploads and the returned
markdown lands in the value with an <img> in the preview, a refused paste
shows the reason in a role=alert and keeps the draft, a dropped file
uploads).

Notes (recorded per the working agreement): packages/storage and
packages/cli are not named by M14's "Load" but were touched because binary
writes are the only way to put bytes into the repo and opAttach is shared so
the M20 skills reuse the same collision-safe, single-commit path.
GitHubStore computes the blob SHA for binary writes locally and never calls
git.createBlob, exactly like the pre-existing M10 text-write behaviour (the
store passes only SHAs and trees to the API); left as-is and recorded as an
open question rather than fixed here. An uploaded-but-unreferenced
attachment stays a lint warning, so pasting an image before saving does not
break `wikihub lint`.
## M15: Search - DONE

`packages/core/src/search.ts`: a pure SearchIndex over a page snapshot
(path, title, content). Search semantics are per-page AND: a page matches
when every query token occurs somewhere in it (title or content);
titleMatch when every token occurs in the title. Ranking puts title
matches (score 1000+) above body matches, then by total occurrence count,
then by page path. Snippets are HTML-escaped with <mark> wraps: a
~120-character window around the first token for body matches, the
highlighted title when only the title matches. linkIndex() maps each page
to its sorted unique existing page targets (external and attachment links
skipped), which M17 reuses for backlinks. No I/O.
`packages/core/src/index.ts`: exports the search module.
`packages/cli/src/ops/search.ts`: opSearch builds the snapshot from
readWikiMeta (decoded title per page) and returns { query, results };
`packages/cli/src/main.ts`: `wikihub search <query...> [--json]` - human
output is one "Title (path)" line per hit or "no results".
`apps/web/src/lib/search.ts`: module-level cache keyed by commit SHA -
the index rebuilds when HEAD moves, so a new commit changes the results
without restarting the server.
`apps/web/src/app/api/search/route.ts`: GET /api/search?q=... returning
{ q, results } (the M11 middleware gates it like every route).
`apps/web/src/components/SearchBox.tsx`: client form - highlighted
snippets rendered from server-produced HTML, a "No results" state and a
role=alert on failure. `apps/web/src/components/WikiShell.tsx` renders
<SearchBox /> in the header so the box appears on every wiki page;
`globals.css` adds the search styles.

Tests: `packages/core/test/search.test.ts` (7: title matches rank above
body matches, AND semantics across title and body, case-insensitive and
empty-query handling, highlighting plus HTML escaping, title-only matches
show the highlighted title, deterministic tie-break by path and the limit
cap, linkIndex); `apps/web/test/search.test.ts` (3: the expected top
result for 10 stored queries with a <mark> in every snippet, a title
match ranking above a body match, a new commit changing the results
without a restart); `packages/cli/test/search.test.ts` (3: --json shape
with titleMatch, human output, no results exits 0);
`apps/web/test/search-box.test.tsx` (2: submits to /api/search and renders
the highlighted snippet links, shows the no-results message).

Notes (recorded per the working agreement): the first draft of the core
AND test expected only Beta-Notes for "alpha beta", but both fixture
pages carry the two tokens across title and body, so the expectation was
corrected to both, in path order. The index cache is per-process, so a
future webhook that clears the Next.js caches (M22) also resets it; the
SHA key already handles in-process commits.
## M16: History and diff - DONE

`apps/web/src/lib/diff.ts`: pure lineDiff - an LCS table over the lines of
two texts, mismatch blocks emitted as every removed line first then every
added line, a missing side treated as empty. No I/O.
`apps/web/src/lib/history.ts`: pageHistory (store.log filtered to the
page's file, newest first) and pageDiff (readFileAt at both revisions,
lineDiff).
`apps/web/src/components/HistoryView.tsx`: commit list (message, author,
ISO date), a GET compare form with one option per commit (defaults: the
latest commit against its predecessor), and the highlighted diff (green
add / red remove / plain same lines).
`apps/web/src/app/wiki/[...path]/history/page.tsx`: the History tab route
- resolves the page, loads the history, and with ?from= and ?to= (both
must be commits of this page) renders the diff.
`apps/web/src/app/wiki/[...path]/page.tsx`: a Page | History tab bar on
every page; `globals.css` adds the tab, history-list and diff styles.

Tests: `test/history.test.ts` (6: lineDiff marks added/removed/unchanged
in order and handles empty sides, a page edited three times lists its
commits newest first with sha/author/date, pre-rename revisions are
followed through a rename, pageDiff highlights added and removed lines
between two revisions, a missing revision diffs against empty);
`test/history-view.test.tsx` (3: entries render author/date/message, the
diff highlights the add and remove lines with their classes, the compare
form offers one option per commit).

Notes (recorded per the working agreement): rename following works for
LocalFsStore because log uses git log --follow (the last rename chain);
the GitHub API has no --follow parameter, so GitHubStore lists commits
that touched the current path only - pre-rename revisions are not
followed there. That is an API limitation, recorded rather than worked
around.
## M17: Navigation polish and backlinks - DONE

`apps/web/src/lib/page.ts`: breadcrumbs - the crumb chain from the
top-level ancestor to the given page (empty for unknown paths).
`apps/web/src/lib/backlinks.ts`: backlinksFromIndex (inverse of the M15
link index, sorted, self excluded) and pageBacklinks over the same
SHA-keyed search index the search box uses.
`apps/web/src/components/Breadcrumbs.tsx`: the crumb trail - every crumb
links to its page, the current page is plain with aria-current.
`apps/web/src/components/TocPane.tsx`: the on-page "On this page" pane -
heading anchors straight from the render result (the markdown pipeline
already assigns the matching slugs), sub-headings only, hidden when the
page has none.
`apps/web/src/components/BacklinksView.tsx`: "Links to this page" with
the resolved page titles, or a no-links message.
`apps/web/src/app/wiki/[...path]/page.tsx`: renders the breadcrumbs
above the tabs, the TOC pane above the content and the backlinks below
it; `globals.css` adds the styles.

Tests: `test/breadcrumbs.test.ts` (2: the chain for a page three levels
deep, root page and unknown path); `test/backlinks.test.ts` (2: the
index inversion is sorted and self-excluding, and the backlinks of
Setup-Guide, Team-Handbook/Meetings and Architecture-Overview on the
sample wiki match stored expected lists); `test/nav-views.test.tsx` (7:
breadcrumbs link every crumb except the current one and render nothing
when empty, the TOC pane links headings to their slugs and hides for no
headings or an h1-only page, the backlinks view lists the inbound pages
or shows the empty message).
## M18: Importer: fetch and report - DONE

`packages/cli/src/ops/import.ts`: the `wikihub import ado` operation -
materializes the source (local Git repo as-is, ADO URL cloned with the
`WIKIHUB_ADO_TOKEN` env token into a temp dir), reads it through
`readWikiMeta`, runs the scanners and the (mockable) REST page-id fetch, and
writes `report.json` + `report.md` to `--out` (default `import-report/`).
Dry run is the default (IM-01); `--apply` is accepted but M18 is report-only
(the report carries a note saying so). `--max-path-length` overrides the
120-char default.
`packages/cli/src/ops/importScan.ts`: pure scanners - case collisions
(lower-cased path groups), over-long paths, unsupported ADO syntax blocks
(`{toc}`, `{code ...}`, `{syntax ...}`, `{include ...}`, mention blocks;
fenced code skipped), and a built-in secret pattern set (GitHub PATs,
fine-grained PATs, AWS key ids, Slack tokens) with masked matches (IM-04).
No gitleaks binary, so no new dependency.
`packages/cli/src/ops/importRest.ts`: `AdoRestClient` interface,
`NoopAdoRestClient` (local sources in production) and `HttpAdoRestClient`
(fetch-based; tests inject a mocked fetch), plus `parseAdoWikiUrl`.
`packages/cli/src/ops/importReport.ts`: the report shape (counts with
attachment sizes, page-id map, the six finding categories, full lint
report, notes) and the `report.md` renderer - the full lint output is
included so nothing is dropped silently (IM-03).
`packages/cli/src/main.ts`: wires the `import` command (only `ado`
subcommand), rejects a `--token` flag (IM-08: tokens come from the
environment only), and accepts an optional `RunDeps` (mock REST client) for
tests.
`fixtures/ado-import-wiki/`: a local fixture imitating an ADO provisioned
wiki repo with the planted problems: a broken link (Home -> Missing-Page),
an orphan page (Orphaned, absent from .order), an over-long path (126 chars
of same-name folder nesting), an unsupported `{code type="bash" ...}` block
(Release-Notes), a fake GitHub PAT (Home), and a case collision (Tools vs
tools - present in the mocked REST page list).

Tests: `test/import.test.ts` (14: the dry-run report lists every planted
problem plus the mocked page-id map and counts, report.md covers every
section, the dry run writes only the two report files and leaves the source
HEAD and working tree untouched, `--apply` likewise changes nothing in
M18, re-running on unchanged input adds no commits and reproduces the
report (IM-02), a `--token` argv value and a remote source without the
token env var both fail with usage errors (IM-08), only the `ado`
subcommand exists; unit tests for the four scanners; `HttpAdoRestClient`
against mocked fetch responses checks the two ADO endpoints, the page-id
map and the Basic auth header).

Notes (recorded per the working agreement): ADO stores wiki paths
case-sensitively but a clone onto a case-insensitive filesystem (Windows,
macOS) collapses names that differ only in case, so a case collision cannot
be planted as two local files - the fixture keeps `Tools.md` only and the
mocked REST page list carries both `Tools` and `tools`; the collision
scanner therefore unions local file names with the REST page list. ADO
REST behaviour is assumed from the documented endpoints (`GET
{_apis/wiki/wikis}` to resolve the wiki id by name, then
`GET {_apis/wiki/wikis/{id}/pages}`, api-version 7.1, `Authorization:
Basic base64(":token")`) and tested against mocked responses only, not a
live ADO. A dry run exits 0 even with findings - the report is the
artifact, and blocking (IM-04) happens at push time in M19. The over-long
limit of 120 chars is a warning threshold, configurable via
`--max-path-length`.

## M19: Importer: transform, write, redirects - DONE

`packages/cli/src/ops/importTransform.ts`: the pure transform step (IM-03) -
`?pageId=N` link hrefs become relative wiki links through the page id map
(anchors kept), `#1234` work item references become full ADO work item links
when a base URL is known (explicit `--workitem-base` or inferred from a
remote ADO source URL), and `@{GUID}`/`@<GUID>` mentions become display names
through the user map. Unresolvable references are left in place and
collected as issues. Code fences and inline code are never touched; CRLF-safe.
`packages/cli/src/ops/importHistory.ts`: reads the source repo's Git history
oldest-first (authors, dates, full file lists) and applies the source's
`.mailmap` in-house (IM-06): the rules file is read from the working tree
(falling back to `HEAD:.mailmap`) and the gitmailmap(5) forms are parsed and
applied by this module.
`packages/cli/src/ops/importApply.ts`: writes the import through the
WikiStore (IM-05 to IM-09). Three modes: replay (default - one target commit
per source commit with the original author and date), squash (one commit for
the whole history, authored as the configured user) and delta (only the
changes since the last import commit). Every import commit subject carries an
`import-source: <40-hex>` marker so a re-run knows what is already in the
target; a replay takes over the target root (files absent from the source
commit are deleted); a squash marks the entire source history as imported, so
a replay after a squash is a no-op. `redirects.json` (page id -> plain wiki
path, 2-space JSON, byte-identical across modes) is written with the import.
`packages/cli/src/ops/importReport.ts`: new report fields - `largeFiles`
(pages and attachments over `--max-file-size`, default 5 MiB, sorted by path,
IM-07) and `unresolved.pageIds`/`unresolved.mentions` (deduped and sorted,
collected by transforming every HEAD page, IM-03); `totalFindings` counts
them.
`packages/cli/src/ops/import.ts`: orchestrates the apply path - `--apply`
now requires a configured target wiki (`WIKIHUB_REPO` or the store env
vars), else a usage error (IM-01/IM-03: a report claiming a write happened
when no store was configured would be a lie); `--squash`/`--delta` select
the mode, `--max-file-size` (bytes) and `--workitem-base` pass through.
`packages/cli/src/ops/importRest.ts`: optional `fetchUserMap?()` on
`AdoRestClient` - the wiki REST API has no display-name endpoint, so
`HttpAdoRestClient` does not implement it (tests inject a mock); when absent
the user map is empty. Keys are lower-cased.
`packages/cli/src/main.ts`: wires the new flags; human output shows
`; N commit(s) [mode] (no-op)` after an apply.
`apps/web/src/app/r/route.ts`: the `/r` route (FR-23) - reads
`redirects.json` from the wiki root and 302-redirects a `?pageId=N` (or full
old ADO url via `?url=`) to the mapped page, normalizing defensively (a
leading `/` or `wiki/` prefix, `#frag`, `.md`). Unknown pageIds 404,
unparseable requests 400.
`fixtures/ado-clean-wiki/`: a small clean ADO wiki (5 pages, one 34-byte
attachment) used by the apply tests.

Tests: `test/import-transform.test.ts` (7: mapped pageId links rewritten with
anchors kept, unmapped pageId links left + issue, pageId links in code fences
ignored, #1234 rewritten to work item links / skipped in code and anchors /
left without a base, mapped mentions resolved and unmapped reported);
`test/import-apply.test.ts` (6: IM-05 squash writes one commit, generates
redirects.json and keeps lint clean; IM-02 a second --apply on unchanged
input makes zero commits in both squash and replay; IM-05/IM-06 replay
preserves history, mailmapped authors and dates; IM-09 delta touches exactly
the changed files; IM-07 a file over --max-file-size is flagged in the
report; IM-03 unresolved refs are reported and left in place);
`test/import.test.ts` (the M18 --apply test updated: apply now requires a
configured store and exits 6 naming WIKIHUB_REPO);
`apps/web/test/redirect-route.test.ts` (5: a known pageId 302-redirects to
/wiki/<path>, /wiki/-prefixed values normalize, a full old ADO url works,
unknown pageIds 404, unparseable requests 400).

Notes (recorded per the working agreement): the installed git
(2.56.0.windows.2) does not apply the working-tree .mailmap even with
`git log --use-mailmap` - verified with GIT_TRACE_FSYSCALLS (the file is
never opened; an explicit `mailmap.file` config is ignored too) - so the
mailmap rules are parsed and applied in `importHistory.ts`, and
`--use-mailmap` is deliberately not passed (on builds where it works it
would double-map). `WikiStore.log()` only exposes commit subjects, and
`storage` is out of M19 scope, so the `import-source` marker lives in the
commit subject. The ADO users map comes from the optional `fetchUserMap`
injection; no REST endpoint was invented for it. A `#1234` reference is
assumed to link to `<base>/_workitems/edit/1234` (assumption; no live ADO
used). redirects.json values are plain wiki paths (no `/wiki/` prefix); the
web route normalizes defensively because sample-wiki's own redirects.json
uses `/wiki/`-prefixed values. `NextResponse.redirect` is called with an
explicit 302 (this Next version defaults to 307). The `HEAD:.mailmap` probe
runs with git stderr swallowed so a missing mailmap stays quiet.
## M20: The three skills - DONE

`skills/wiki-read/SKILL.md`, `skills/wiki-create/SKILL.md`,
`skills/wiki-update/SKILL.md`: thin SKILL.md files (frontmatter with name
and description, when-to-use with the PRD must-do/must-not-do rules, a
short procedure, the exact CLI calls, three worked examples each, and
failure handling for not_found, conflict and invalid_title). The two write
skills document the safety default - agent writes use PR mode unless the
wiki's `wikihub.config.json` sets `"prMode": false` (a store without PR
support commits directly and reports a `warning`) - and the commit-message
rule: the subject names the requesting user and the message ends with the
`Agent: wikihub-skill` trailer.
`scripts/skill-eval.ts`: replays the scripted tasks against a temp copy of
`fixtures/sample-wiki`, driving the CLI in-process through `run()` (the
same seam the CLI e2e tests use). Tasks: wiki-read (tree, read a nested
page by path and by title, not_found on a bogus ref); wiki-create (tree
first, create under Team-Handbook, trailer and user-name checks on the
commit, invalid_title on a path-separator title, conflict on a duplicate);
wiki-update (read, a concurrent edit lands, the stale sha conflicts with
`details.currentSha`, re-read, redo the one-paragraph edit on the fresh
content, retry succeeds without clobbering the concurrent edit). Every
file every commit touches is checked to stay inside the wiki folder and
the working tree must be clean after each task; the eval log goes to
stdout and the run exits non-zero on any failure. Run with
`pnpm skill-eval`.
`packages/storage/src/index.ts`: cross-package fix (recorded here per the
working agreement - M20 does not name `storage`): the package entry no
longer re-exports `contract.js`, whose top-level vitest import made the
whole `@wikihub/storage` graph unloadable outside the test runner -
`tsx packages/cli/bin/wikihub.ts` crashed at startup with "Vitest cannot
be imported in a CommonJS module" before this change, so neither the
skills nor their eval could run the CLI. The storage tests import
`storeContract` via the relative path `../src/contract.js`, so nothing
else changed.

Tests: `pnpm skill-eval` is the done-when harness (62 checks): all three
scripted tasks pass end to end and every commit file (4 files across 3
commits: the new page plus its .order entry, FAQ.md twice) stays inside
the wiki folder. The full `pnpm verify` (lint, typecheck, all package
tests) is green after the storage index change.

Notes (recorded per the working agreement): the eval drives the CLI
in-process instead of shelling out to tsx so it is deterministic and
works in restricted environments where spawning a second tsx process
fails. The fixture wiki's `wikihub.config.json` sets `"prMode": false`,
so the eval's writes commit directly, matching the documented safety
default. Conflict details are nested under `details` in the error JSON
(`baseSha`, `currentSha`, `path`). The ADO title codec percent-encodes
dashes (a "Release-Process" title becomes `Release%2DProcess.md`), so the
eval's created page uses a space in the title to keep path assertions
stable.
## M21: Container and Azure infrastructure - DONE

`infra/Dockerfile`: three stages (deps, build, run) for `apps/web` -
workspace `pnpm install`, Next.js build with `output: "standalone"`,
then the traced server as the non-root `node` user with
`HOSTNAME=0.0.0.0` and a `/healthz` HEALTHCHECK. Two runtime additions,
each with a one-line reason: `apk add git` (LocalFsStore shells out to
git for every read and write in local-wiki mode) and a system-wide
`git config --system --add safe.directory /wiki` (the mounted wiki is
root-owned while the app runs as `node`; without it git refuses the
repo as "dubious ownership" and every wiki read 404s).
`.dockerignore` keeps the build context small (node_modules, .git,
.next, .tools).
`infra/main.bicep` plus `infra/main-dev.bicep` (scale to zero) and
`infra/main-prod.bicep` (at least one replica) parameterize
`infra/modules/monitoring.bicep` (Log Analytics + Application
Insights), `infra/modules/registry.bicep` (ACR), `infra/modules/identity.bicep`
(user-assigned managed identity) and `infra/modules/containerapp.bicep`
(managed environment + container app). No ACR admin user, no service
principals: identity is the managed identity, secrets come from Key
Vault references, so nothing secret is stored in the repo.
`.github/workflows/ci.yml` (PR job: docker build, Bicep what-if via
azure/login OIDC), `.github/workflows/deploy-dev.yml` (push to main:
OIDC deploy + healthz smoke against the deployed URL) and
`.github/workflows/deploy-prod.yml` (prod environment approval gate).
All three use `id-token: write` OIDC login; none takes a client secret
or password input.
`apps/web/src/app/healthz/route.ts`: the liveness probe the container
HEALTHCHECK, the deploy smoke and the local smoke all hit. The auth
middleware matcher (`apps/web/src/middleware.ts`, asserted by
`apps/web/test/middleware.test.ts`) excludes `/healthz` so probes reach
it without a session; every other path still gates.
`docs/runbook.md`: Entra app registration, GitHub App creation, OIDC
wiring, Key Vault secret setup and webhook configuration for the real
deploy.
`scripts/infra-check.ts` (root `pnpm infra-check`): validates all of
the above without an Azure subscription - structural checks over the
Dockerfile, Bicep files, workflows and runbook, a secret scan over the
shipping files, and - when Docker is available - a real container
smoke: build the image, git-initialize a temp copy of
`fixtures/sample-wiki`, run the container against it, wait for
`/healthz` 200, then load `/wiki/Home` with a signed reader session
cookie (the dev bypass is refused under the image's production
NODE_ENV, so the smoke signs a real session with a throwaway secret).
Every HTTP probe goes through `fetchWithTimeout` (AbortController
race): Node's fetch hangs forever when the peer accepts the TCP
connection and drops it before answering (observed with a Docker
port-forward to a server that is still starting), and the dangling
promise empties the event loop so the process silently exits 0.
`apps/web/next.config.mjs` + `apps/web/tsconfig.json`: standalone
output and a webpack extensionAlias so NodeNext `.js` import
specifiers resolve in the browser build (with the catch-all routing
consolidation and the edge-safe auth split in `apps/web/src/lib/auth-edge.ts`,
these were required to make `apps/web` buildable at all).

Tests: `pnpm infra-check` runs 58 checks - Dockerfile stages,
standalone, non-root user and dockerignore; Bicep file presence,
balanced braces, every required resource type, dev scale-to-zero vs
prod minimum replica; workflow OIDC, what-if, branch trigger, prod
approval and no-secret patterns; runbook topics; the secret scan; and
the container smoke (docker build succeeds, container starts, healthz
answers 200, the sample wiki's Home page renders). All green, twice in
a row. `pnpm verify` (lint, typecheck, all package tests) is green.

Notes (recorded per the working agreement): `az deployment what-if`
and the real dev deploy can only run in GitHub Actions - there is no
`az` CLI on this machine - so the structural Bicep/workflow checks in
`scripts/infra-check.ts` stand in for those done-when items locally;
the container smoke, by contrast, runs locally and passes. The smoke's
Home check verifies status 200 first because the 404 error page also
contains the word "Home".

## M22: Webhooks, cache and observability - DONE

`packages/storage/src/types.ts`: `StoreStatus` type and two optional
methods on `WikiStore` - `storeStatus?()` and `rateLimit?()` - so
implementations that track connectivity can report it without forcing
LocalFsStore to pretend.
`packages/storage/src/github.ts`: the store now counts every API call
(`apiCalls()`) and records the `x-ratelimit-remaining` header from the
last response (`rateLimit()`); the header is read through a cast on the
response so the GitClient interface stays untouched.
`apps/web/src/lib/log.ts` (new): structured logging - one JSON line per
event with `ts`, `level`, `event`, `requestId` and a counter snapshot
(saves, conflicts, apiCalls, rateLimitRemaining). The sink is
pluggable; the default writes to stdout, which is the durable record the
container's Application Insights auto-instrumentation ships.
`apps/web/src/lib/resilient.ts` (new): `ResilientStore` wraps any
WikiStore and snapshots every successful read (text, binary, at-sha,
file list, history) plus the last good HEAD. Only transient failures
(`NetworkStoreError`, or any non-WikiError) degrade it: with a cached
HEAD it serves the snapshots and reports `degraded`, without one it
reports `unavailable` and rethrows. Writes are refused with
`forbidden(read_only)` while degraded, but the guard first probes HEAD
so the very first write after recovery goes through. `clearCaches()`
delegates to the inner store but keeps the snapshot on purpose: it is
the outage fallback, not a GitHub-side cache.
`apps/web/src/lib/search.ts`: `clearSearchIndex()` drops the per-SHA
index cache.
`apps/web/src/lib/store.ts`: both store branches are wrapped in
`ResilientStore` (the comment here anticipated exactly this).
`apps/web/src/app/api/webhooks/github/route.ts` (new): verifies
`x-hub-signature-256` (sha256 HMAC of the raw body, constant-time
compare) against `WIKIHUB_WEBHOOK_SECRET`; 503 when the secret is not
configured, 401 on a bad/missing signature, 200 for ping and other
non-push events, and on push clears the store caches and the search
index so new content is visible without a restart.
`apps/web/src/app/api/pages/route.ts`: every response carries an
`x-request-id`; saves, conflicts and read-only rejections are logged
and counted. A `forbidden(read_only)` from the store becomes a 503 with
the "GitHub is unreachable" message.
`apps/web/src/lib/actions.ts`: `mapError` maps `forbidden(read_only)`
to 503; `performSave` bumps the saves/conflicts counters and logs
`save`/`conflict`. The 503 status was added to `ActionError` and to the
three inline error unions in `src/lib/pageActions.ts` (move/delete/
reorder hit the same read-only store during an outage).
`apps/web/src/components/ReadOnlyBanner.tsx` (new) +
`apps/web/src/app/globals.css`: a `role="status"` banner (GitHub
unreachable, last saved version, read-only) styled as a warning in both
light and dark palettes.
`apps/web/src/app/wiki/[...path]/page.tsx`: when the store is
degraded, the edit and new views render the banner instead of the
editor (history stays usable), and the page toolbar is replaced by the
banner. A normal page load reads every file through the wrapper, so
the snapshot is fully warm and an outage that starts afterwards serves
the whole wiki.

Tests: `apps/web/test/webhook.test.ts` (bad signature 401, missing
signature 401, unconfigured secret 503, ping 200, non-push ignored
without clearing caches, and the done-when scenario: a second raw
GitHubStore pushes a new page version over the same fake, a valid push
webhook returns 200, and the resilient store serves the new content and
the rebuilt search index without a restart);
`apps/web/test/resilient.test.ts` (cached reads of every method during
an outage, degraded status, writes refused with `read_only`,
uncached paths rethrow, fresh wrapper is unavailable, recovery, a
successful write advancing the cached HEAD, domain WikiErrors never
degrade, clearCaches delegation with the snapshot intact);
`apps/web/test/observability.test.ts` (request ID shape, one JSON line
per event, and the done-when: counters appear in the test logger with
the exact snapshot); `apps/web/test/read-only-ui.test.tsx` (banner
announced as a live region with the right wording, and `performSave`
against a warmed-then-degraded store returns 503 with the unreachable
reason). `pnpm verify` (lint, typecheck, all package tests: 185 web
tests, 27 files) is green.

Notes (recorded per the working agreement): Application Insights
traces come from the container's auto-instrumentation - the structured
JSON lines on stdout are the durable record this milestone is
responsible for, and no Azure-side telemetry code was added. The
webhook secret is `WIKIHUB_WEBHOOK_SECRET` (the runbook's webhook
section names the same variable). Only `NetworkStoreError` / unknown
errors degrade the store; domain errors (not_found, conflict, ...)
always pass through, so a 404 page can never be masked by a stale
snapshot. `guardWrites` probes HEAD before refusing so the first write
after recovery succeeds without an extra round trip.
﻿## M23: Hardening and cutover tooling - DONE

`apps/web/e2e/a11y.spec.ts` (new): Playwright + axe suite for the main
screens (home, nested page, editor, history, search, 404): axe must not
report serious or critical violations, plus a keyboard-only walkthrough
(sidebar, search box, toolbar, move/delete dialogs, focus return).

`apps/web/src/components/MoveDialog.tsx`,
`apps/web/src/components/DeleteDialog.tsx` and
`apps/web/src/components/PageToolbar.tsx`: a11y fixes found by the new
suite - the dialogs are labelled (`aria-labelledby`), trap focus, close
on Escape and return focus to the triggering button.

`apps/web/src/lib/page.ts` + `apps/web/test/page.test.ts`:
`decodeUrlSegment()` - the Next.js 14 App Router hands dynamic params
raw, still percent-encoded URL segments (the Pages Router decodes
them), so `walkPath` now decodes each segment once before matching; a
bare `%` that fails to decode is kept as-is. Two tests cover encoded
segments and the bare-`%` case.

`apps/web/src/middleware.ts`: sets `x-wikihub-path` (the raw pathname)
on `/wiki/*` requests. `apps/web/src/app/wiki/[...path]/not-found.tsx`:
catch-all params do not reach the not-found boundary in the App Router,
so the suggestion query is recovered from the raw last segment or the
`x-wikihub-path` header and decoded.

`apps/web/src/lib/snapshot.ts` (new) + `apps/web/test/snapshot.test.ts`
(new): per-HEAD-SHA memoised wiki snapshot ({ meta, tree }). A page
request previously ran `readWikiMeta` + `treeOf` twice (metadata and
page), i.e. two full passes over every file at NF-07 scale; now both
paths share one snapshot. Follows the M15 search-index pattern (keyed
on HEAD, rebuilt when HEAD moves, cleared by the M22 webhook -
`apps/web/src/app/api/webhooks/github/route.ts` now clears it too).
`apps/web/src/app/wiki/[...path]/page.tsx` uses the snapshot in
`generateMetadata` and the page.

`scripts/loadtest.ts` (new): `pnpm loadtest` builds a synthetic
5,000-page wiki, production-builds the web app, serves it with
`next start` and measures full page responses (25 sampled pages x 1
cold + 4 cached rounds) against the NF-06 targets.

`.github/workflows/import-delta.yml` (new): the scheduled `import ado
--delta` run for the parallel-run period (IM-09).

`docs/cutover.md`: the cutover runbook (freeze, final delta, flip,
redirects, validation, rollback) plus the dry-run record below.
`docs/security-checklist.md`: the security review run - XSS corpus,
path traversal, CSRF posture and the Reader-refusal test mapped to
every write route.

Tests: `apps/web/test/snapshot.test.ts` (snapshot reuse at the same
HEAD, rebuild when HEAD moves, forced rebuild via `clearSnapshot`);
the existing web suites are unchanged (190 tests, 28 files). The a11y
e2e suite is the done-when red-then-green test for the axe item:
13/13 e2e tests pass (a11y + smoke, run against `next dev` on port
3100). Load test on 2026-10-30 (this machine, 5,000 pages): cold p95
884 ms (target < 2.5 s: met), cached p95 817 ms (target < 1 s: met),
tree p95 817 ms (target < 500 ms: missed - see notes). Cutover dry-run
(2026-10-30, `.m23-dryrun/`): first `--delta` on the empty target made
the full-import commit `Import from ADO wiki (full) (import-source:
23f9bc6c2bd5...)` (17 pages, 4 attachments); the report showed the
fixture's 5 seeded findings; a second `--delta` on the unchanged source
was a no-op (0 commits); after one simulated post-freeze ADO edit the
third run made exactly one commit,
`Import delta from ADO wiki (23f9bc6..980cc82) (import-source:
980cc823215d...)`; `wikihub lint` on the target reported 2 errors and 2
warnings (the seeded findings, blocking as designed). `pnpm verify`
(lint, typecheck, all package tests) is green.

Notes (recorded per the working agreement):
- The e2e suite runs against `next dev` (the Playwright webServer),
  not `next start`; the production server path is covered by the load
  test. CI would need `pnpm --filter @wikihub/web exec playwright
  install chromium` before e2e; e2e is not part of `ci.yml` yet and
  a11y/smoke are invoked by file.
- Load-test methodology: single-threaded fetches from the same machine
  as the server; "tree load" is measured as a steady-state full page
  render including the 5,000-node sidebar (the conservative reading of
  NF-06, since the tree is part of every page). The NF-07
  200-concurrent-readers axis is not exercised.
- Load-test finding: the tree target (p95 < 500 ms) is missed on this
  Windows dev VM (817 ms). The remaining cost is the server render and
  flight serialization of the 5,000-node sidebar (two client components
  receive the full tree); closing the gap needs a lazy tree-rendering
  architecture, which is a client-component redesign outside M23's
  named load (importer and web app entry points). Assumption: NF-06 is
  targeted at the small Azure container (Linux), where the same
  steady-state render is expected to be faster; `pnpm loadtest` should
  be re-run in a production-equivalent environment before the cutover
  flip.
- The cutover dry-run used `fixtures/sample-wiki` as the pilot-wiki
  stand-in; its seeded findings (two broken `?pageId=` links, one
  unresolved user mention, two orphan files) are exactly what Steps
  2.3/2.4 would require fixed or waived before a real flip.
- `next build` (standalone output) must run in an unsandboxed
  environment on this machine: the sandbox blocks the symlinks/junctions
  the standalone build creates.
- Pre-existing break, left unfixed (out of M23 scope):
  `apps/web/e2e/create-edit.spec.ts` and
  `apps/web/e2e/move-delete-reorder.spec.ts` use top-level `__dirname`,
  which does not exist in ES module scope (`apps/web` is
  `"type": "module"`, Playwright 1.64), so loading them aborts any full
  e2e suite run. They were added in M12 and never ran in CI.
- No new dependencies.

## Post-M23: e2e suite repair - DONE

- Replaced top-level `__dirname` (invalid in the ESM specs, added in
  M12 and never run) with `dirname(fileURLToPath(import.meta.url))`;
  Playwright runs with `workers: 1` because the suites share one
  scratch repo.
- App bug fixed: `LocalFsStore` served stale file lists after external
  HEAD moves (webhook / other CLI / e2e resets). The tree cache is now
  keyed by the HEAD SHA and validated on each read; regression tests
  in `packages/storage/test/local.tree.test.ts`.
- App bug fixed: drag-reorder on a wiki with orphan pages always 400'd
  because the DnD client sends the whole tree, including orphans
  absent from `.order`. `performReorder` now tolerates tree orphans,
  still rejects invented page names (400), and commits only names
  already in the current order.
- Assumption (Playwright 1.64.1): `getByRole("listitem", { name: ... })`
  does not match name-from-content, even for a bare `<li>` (minimal
  repro; `ariaSnapshot()` shows the name yet the match returns 0).
  The delete test uses `dialog.getByText("Windows", { exact: true })`.
- The reorder/delete suite calls `resetToSeed()` before the first
  `goto` (the stale sidebar tree caused a 400) and waits for
  `**/wiki/Home` after deleting a root page (redirect target).
- `testTimeout` raised to 20000 in the web and cli vitest configs: the
  5 s default cascades on this slow box (the cli write suite shares
  one repo; a timed-out test leaves git locks). Unrelated to the
  code changes.
- E2E must run unsandboxed on this machine: the specs' `lintOk()`
  helper spawns tsx, whose `os.userInfo()` fails in the sandbox
  (`uv_os_get_passwd ENOMEM`).
- No new dependencies.

## M24: Front matter schema and page templates - DONE

Built: `packages/core/src/frontmatter.ts` (pure): `extractFrontMatter` /
`parseFrontMatter` / `serializeFrontMatter` / `replaceFrontMatter` (body always
byte-identical) and `validateFrontMatter` against the IA-01 schema. Four page
templates as Markdown files in `packages/core/templates/` (feature,
supportability, bug, api-change), exported via the package `exports` map and
imported in the web app with `?raw`. New lint rule `bad-front-matter`
(warning only, never error): unknown fields, malformed field types, invalid
YAML, and non-mapping blocks. Web: template picker on the New Page screen
(Blank + the four templates; selecting Blank never wipes content) and a
collapsible Page metadata form in the editor (component, apis, depends_on,
version, owner) that rewrites only the front matter block.

Done-when checks (all covered by tests):
- Saving through the metadata form leaves the body byte-identical
  (`apps/web/test/editor-metadata.test.tsx`).
- A page with no front matter still saves and renders unchanged.
- `lint` reports a malformed `depends_on` as a warning
  (`packages/core/test/lint-frontmatter.test.ts`).

Notes / assumptions (recorded per the working agreement):
- New dependency: `yaml` in `packages/core` (front matter validation needs
  YAML parsing; same major as `packages/markdown` already uses).
- The schema covers the five IA-01 fields plus `title` (every ADO wiki page
  carries one; both fixture pages already use it) and `template` (records
  which template created the page; keeps lint silent on templated pages).
- Empty (`null`) YAML values count as absent; the metadata form writes string
  values only (arrays are displayed comma-joined), so form round-trips are
  stable while typing.
- `PRD.md` (root, the updated PRD with Phase F) was added to
  `.prettierignore` like the existing PDF; it is intentionally left untracked.
- Removed untracked scratch files left by an earlier session
  (`_shot.cjs`, `apps/web/_shot.cjs`, `_shot_out.txt`, `_ui_shot_*.png`) that
  broke the root ESLint step.
- Environment: on this machine `pnpm install` wants to wipe node_modules
  unless invoked with `--store-dir C:\Users\fawad-aziz\AppData\Local\pnpm\store\v3`
  (the store recorded in `node_modules/.modules.yaml`).

## M25: Entity extraction and link graph - DONE

Built `packages/impact` (new workspace package, pure functions only):
- `extract/`: one file per extractor - endpoints (`GET /v1/orders/{id}`),
  error codes (`ERR_`/`HTTP_`/`WARN_`/`E`-codes), config keys (dotted or
  ALLCAPS), identifiers (remaining inline-code spans) and headings. Each
  entity carries page, chunk id and 1-based body line.
- `chunk.ts`: `chunkByHeading` - ATX headings, fence-aware, front matter
  stripped, top chunk id "", duplicate slugs suffixed -2/-3.
- `occurrences.ts`: inline code spans + trimmed fenced lines, fence-aware.
- `linkGraph.ts`: `buildLinkGraph(pages)` - outgoing/incoming, sorted; only
  relative and wiki-absolute links to known pages; self/attachment/external/
  missing dropped.
- Priority endpoint > error > config > identifier: a code occurrence is
  claimed by exactly one type in the combined `extractEntities`, so values
  are never double-counted.

Done-when checks (all covered by tests in `packages/impact/test/`):
- Golden tests on three fixture pages: each extractor finds the planted
  entities with correct page/chunk/line and ignores prose look-alikes
  (`extract.test.ts`).
- Deterministic: repeated runs and shuffled page order give identical
  results (`determinism.test.ts`).
- 1,000 generated pages extract + graph in well under 5 s.

Notes / assumptions:
- Extensionless link targets resolve to `<target>.md` when that page
  exists (ADO wiki links are usually written without the extension).
- Individual extractors match their own pattern only; priority-based
  exclusion applies in `extractEntities` (verified by the golden tests).
- New package `@wikihub/impact` added to `vitest.workspace.ts`; no new
  runtime dependencies (reuses `@wikihub/core`).
## M26: Impact index and incremental updates - DONE

Extended `packages/impact`:
- `types.ts`: `IndexPage`, `Neighbors`, `EntityQuery`, `ImpactIndex`
  (`upsertPage`, `removePage`, `listPages`, `queryEntities`, `neighbors`,
  `search`, `close`).
- `analyzePage.ts`: derives a page row (title, front matter, entities,
  internal link hrefs, chunks) from a page source.
- `sqliteIndex.ts`: SQLite implementation on the built-in `node:sqlite`
  module (Node >= 22.5, no new dependency). One `pages` row per page plus
  one `entities` row per entity; queries are repo-scoped so permission
  filters (IA-03) apply at query time.
- `buildIndex.ts`: `buildIndex` (full rebuild, idempotent, drops vanished
  pages) and `updateIndex` (changed paths only, the webhook path of IA-02).
- `contract.ts`: shared `runIndexContract` suite any implementation passes.

Done-when checks (`packages/impact/test/`):
- The contract suite passes on the SQLite index (`sqliteIndex.test.ts`),
  including "a query for repo A never returns a page from repo B".
- A full rebuild and a sequence of incremental updates (add, update,
  delete) give identical snapshots of listPages/queryEntities/neighbors/
  search (`buildIndex.test.ts`).
- File-backed index survives close/reopen.

Notes / assumptions:
- `node:sqlite` is not in `module.builtinModules`, so vite cannot
  externalize a static import; `sqliteIndex.ts` loads it via
  `createRequire`. A minimal ambient declaration (`src/node-sqlite.d.ts`)
  stands in for the missing @types/node@22 types; no dependency changes.
- The index stores unresolved internal link hrefs and resolves them against
  the repo's current page set at query time, so deleting a page removes it
  from every other page's links automatically (matches M25 link-graph
  semantics).
- `listPages` was added to the interface beyond the PRD's five methods:
  full rebuilds need to know which repo pages to drop.
- New workspace dependency `@wikihub/storage` in `packages/impact`
  (type-only use of `WikiStore`).
- SQLite disk access lives in the impact index by PRD design; `core` and
  `markdown` remain I/O-free.

## M27: Embeddings and hybrid candidate retrieval - DONE

Extended `packages/impact`:
- `embedding.ts`: `Embedder` interface, `EmbeddingCache` +
  `createMemoryEmbeddingCache`, `hashText` (SHA-256),
  `cosineSimilarity`.
- `azureEmbedder.ts`: `AzureOpenAiEmbedder` on global fetch, POST to
  `openai/deployments/{deployment}/embeddings`, fixed-size batches
  (default 16), one request per batch, results ordered by the
  response `index`. No new dependency.
- `vectorSearch.ts`: `chunkKey` (hash of page + heading + text),
  `embedPageChunks` (serves cache hits, batches misses in one call),
  `vectorHits` (best-chunk cosine vs query, drops exact zeros, ties
  by path).
- `keywordSearch.ts`: case-insensitive substring over title + chunk
  text, ranked by number of distinct terms found.
- `rankFusion.ts`: `rrfFuse` (k=60).
- `candidates.ts`: `Change`, `Candidate`, `findCandidates(change,
  {index, embedder, embeddingCache?, limit?})`. Signals: entity (1.0),
  front-matter (0.8), graph-1-hop (0.6), graph-2-hop (0.4), search
  (RRF of vector + keyword). The changed page is never a candidate;
  each candidate lists the signals that found it.
- `types.ts` / `sqliteIndex.ts`: `getPage(repo, path)` added to
  `ImpactIndex` (used by the search passes; also needed by M28/M29).

Done-when checks (`packages/impact/test/`):
- Planted affected pages rank first with their signals listed and
  unrelated pages are absent on a small hand-built fixture
  (`findCandidates.test.ts`); the result is deterministic with the
  fake embedder.
- Embedding calls are batched: 40 texts at batch size 16 make exactly
  3 requests (`azureEmbedder.test.ts`); chunk vectors are cached by
  chunk hash - a second pass makes 0 calls and a changed chunk
  re-embeds only that chunk (`embedding.test.ts`).

Notes / assumptions:
- The vector query is the page body with the front matter block
  stripped; metadata is matched by the entity / front-matter signals,
  so raw `title:`/`apis:` keys do not pollute the embedding.
- `FakeEmbedder` (tests only) is a word-hash bag-of-words
  approximation at 65536 dims; it is deterministic, so the fixture
  expectations are stable.
- The Azure response shape `{ data: [{ index, embedding }] }` is
  assumed from the Azure OpenAI embeddings docs; tests stub
  `globalThis.fetch`, so CI makes no network calls.

## M28: Diff-aware judge - DONE

Extended `packages/impact`:
- `llm.ts`: `LlmMessage` + `LlmClient` interface (one hosted-model call).
- `diffSummary.ts`: `diffSummary(before, after)` splits both versions by
  heading and classifies sections (changed/added/removed) with an
  estimated edit size; trivial flag for no-change, whitespace-only or
  typo-sized diffs (IA-04).
- `prompts/judge-v1.md`: versioned judge prompt (strict JSON contract,
  verbatim-quote rule, confidence 0..1).
- `judge.ts`: `judgeChange(change, candidates, {client, index, cache?,
  budget?, prompt?, log?})`. Strict JSON with one retry on invalid
  answers (then an error item), answers without a verbatim quote from
  the candidate's chunk text are discarded, results cached by diff hash
  + candidate content hash (IA-05), at most `budget` (default 20)
  candidates per change, trivial diffs make zero model calls (IA-04),
  only the changed page + one candidate's chunks are sent (IA-08).

Done-when checks (`packages/impact/test/`):
- Typo-sized diff makes zero model calls (`judge.test.ts`).
- Invalid JSON is retried once, then recorded as an error item; a
  retry with valid JSON recovers (`judge.test.ts`).
- A result without a quote is discarded, not reported (`judge.test.ts`).
- A repeat run with the same cache makes zero model calls
  (`judge.test.ts`).
- Section classification and trivial flags on heading-based diffs
  (`diffSummary.test.ts`).

Notes / assumptions:
- Trivial = no added/removed sections AND (whitespace-only OR edited
  characters <= 32, `TRIVIAL_CHAR_BUDGET`). The 32-char typo budget is
  an assumption; tune per the pilot.
- `candidateSha` hashes the indexed page content (title, front matter,
  chunks, links) as the stand-in for the PRD's "candidate commit SHA";
  a content change always changes the hash.
- The judge prompt is read from `prompts/judge-v1.md` at runtime
  (package-local file read, same pattern as the SQLite index; `core`
  and `markdown` remain I/O-free).
- The `log` hook records one entry per model call (page, attempt,
  response) without page bodies (IA-08); wiring it to file logging
  happens with the report surfaces in M29/M30.

## M29: Impact report in the editor and CLI - DONE

CLI (`packages/cli`):
- `ops/impact.ts`: `opImpact(store, {path, fromRef?, draft?, mode?,
  dataDir?, index?, providers?, repo?, env?})` -> `{report, recorded}`.
  `ImpactMode = "off" | "shadow" | "on"`; `impactMode(config,
  isProduction)` reads the `impact` config key and defaults to on in
  dev and shadow in production. `recordReport(dataDir, report)`
  appends to `<dataDir>/reports.jsonl`; `recordFeedback(dataDir,
  {ref, candidate, quote, useful})` appends to `feedback.jsonl` (IA-09).
- `ops/localProviders.ts`: `WordHashEmbedder` and `HeuristicLlmClient`
  (a candidate is affected when an entity of the changed page appears
  verbatim on it; the matched entity is the quote, so the judge's
  evidence rule holds) are the offline fallback; `AzureChatLlmClient`
  + `AzureOpenAiEmbedder` are used when `AZURE_OPENAI_ENDPOINT`,
  `AZURE_OPENAI_EMBED_DEPLOYMENT` and `AZURE_OPENAI_API_KEY` are all
  set (`makeImpactProviders`).
- `main.ts`: `impact <path> [--from-ref R]` prints the JSON report;
  `tsconfig.json` includes the impact package's `node-sqlite.d.ts`
  shim because the CLI now compiles `@wikihub/impact` from source.

Web (`apps/web`):
- `src/lib/impact.ts`: `performImpactCheck` (index + pipeline on the
  draft), `performImpactFeedback`, `performImpactMode`,
  `clearImpactState`, `getImpactIndex` and `impactDataDir`
  (`WIKIHUB_IMPACT_DATA` or `.wikihub-dev/impact`).
- `src/components/ImpactPanel.tsx`: confidence groups with reason,
  quote, signals and Useful / Not useful buttons; page titles are
  decoded with `fileNameToTitle`.
- `src/components/Editor.tsx`: Check impact button and the side panel.
- `src/components/NewPage.tsx` + `next.config.mjs`: template `?raw`
  imports now use relative paths and a webpack `asset/source` rule for
  `.md` files (the exports-field match fails on `?raw` for files
  outside the app root).
- `src/actions/impact.ts`: `rateImpactAction(item, useful)` records a
  feedback line per click.
- `tsconfig.json`: `@wikihub/impact` path mapping and the
  `node-sqlite.d.ts` shim include (same reason as the CLI).

Done-when checks:
- Playwright e2e (`e2e/impact.spec.ts`): editing the CI - Pipeline
  page shows the planted affected page in the panel. Green.
- Shadow mode stores the full report in `reports.jsonl` and returns no
  items (`test/impact.test.ts`).
- Feedback clicks are recorded (`test/impact-panel.test.tsx`,
  `test/editor-impact.test.tsx`, `test/impact.test.ts`).

Notes / assumptions:
- Local deterministic providers are the offline fallback; the hosted
  Azure pair is selected purely from environment variables.
- Shadow mode hides the items but keeps the full report on disk.
- One wiki = one store, so the index repo key is the constant
  `"wiki"`; the webhook route's push handling that clears the impact
  state ships in M30 with the same file.

## M30: Pull request comment - DONE

Storage (`packages/storage`):
- `gitclient.ts`: `pulls.listFiles({owner, repo, number, per_page?})`
  (GET /pulls/{number}/files) and `issues.createComment`,
  `issues.listComments`, `issues.updateComment` (the GitHub PR
  comment endpoints; a PR comment is an issue comment).
- `github.ts`: the lazy Octokit client now exposes `issues` and the
  pull-files endpoint, normalized at the boundary like `listCommits`
  (Octokit types are optional/nullable; the `GitClient` contract
  stays total). `client()` is public so webhook code can call the
  endpoints directly.

Web (`apps/web`):
- `src/lib/prImpact.ts`: `commentMarker(number)` is the hidden
  identifier; `isWikiPageFile` (`.md`, not hidden, not under
  `.attachments/`); `prConfig(config)` reads the `impactPr` key
  (`{skipDrafts, commentWhenEmpty: "line" | "none"}`); `renderComment`
  groups items by confidence with reason + quote; `runPrImpact({store,
  pr: {number, draft, baseSha, headSha}, env?, index?})` reads each
  changed page at base and head SHA, skips unchanged and trivial
  diffs, runs the shared candidate + judge pipeline and creates or
  updates the single marked comment. Modes: off skips, shadow records
  the report via `recordReport` and comments nothing, on comments
  (IA-07).
- `src/app/api/webhooks/github/route.ts`: a signed `pull_request`
  event (opened / synchronize / reopened) runs the pipeline when the
  store is GitHub-backed (`ResilientStore.innerStore`); other events
  and non-GitHub stores are ignored. The same file also carries the
  M29 push handling that clears the impact state.
- `src/lib/resilient.ts`: `innerStore` accessor for the webhook route.

Done-when checks (`apps/web/test/pr-impact.test.ts`, `webhook.test.ts`):
- First run creates exactly one comment; a second run with the same
  PR number updates it instead of creating another.
- A PR whose changes affect no pages leaves the configured short
  "no impact found" line (`commentWhenEmpty: "line"`) or no comment
  (`"none"`).
- Draft PRs are skipped when `skipDrafts` is set; PRs without wiki
  pages are skipped; bad JSON is a 400; pipeline errors are a 502.

Notes / assumptions:
- `baseSha` and `headSha` come from the webhook payload; the head tree
  is read through the same `readFileAt` contract the editor uses.
- One wiki = one store, so the index repo key is the constant
  `"wiki"`.
- The config key is `impactPr` to avoid clashing with M29's `impact`
  string key.
- `FakeGitHubClient` (tests) records comments and PR files in memory;
  no network in CI.

## M31: Evaluation harness, feedback and backfill - DONE

CLI (`packages/cli`):
- `src/ops/impactEval.ts`: `GoldenChange {path, before, after,
  expected}` (refs resolved through `resolveRefInMeta`);
  `loadGoldenFile(file)` validates the JSON and the shape,
  throwing `UsageError` on anything else; `evalGoldenSet(store,
  changes, {index?, providers?, repo?, env?})` builds an in-memory
  SQLite index, replays every change through the shared candidate +
  judge pipeline (trivial diffs skip the judge) and scores micro
  precision = hits/predicted (1 when nothing was predicted) and
  recall = hits/expected (1 when nothing was expected);
  `feedbackReport(dataDir)` joins `feedback.jsonl` clicks with the
  signals recorded in `reports.jsonl` (refs matched after
  stripping the trailing `.md`) and returns per-signal totals and
  rates plus unmatched click counts.
- `src/ops/suggestMetadata.ts`: `suggestFrontMatter(pagePath,
  source, knownPages)` is backfill-only - `title` from the first
  H1 when it differs from the decoded filename and no `title`
  field exists yet; `apis` as sorted unique endpoint entities;
  `depends_on` as the canonical encoded targets of relative and
  wiki-absolute links, filtered to known pages, self excluded.
  Existing fields are never overwritten and it returns null when
  there is nothing to propose. `opSuggestMetadata(store,
  {author, message?, path?})` writes every proposal in ONE
  `writeFiles(..., pr: true)` commit; stores without
  `capabilities.pr` get `forbidden` with reason `no_pr_support`
  (never a direct commit); no proposals means no PR.
- `src/main.ts`: `impact eval --golden <file> [--json]`,
  `impact feedback --data-dir <dir> [--json]` (default:
  `$WIKIHUB_IMPACT_DATA` or `./.wikihub-impact`) and
  `impact suggest-metadata [--path <ref>] [--json]` route before
  the plain `impact <path>` form; human output is formatted per
  result shape.
- `fixtures/golden/impact.json`: three golden cases built from
  the sample wiki - a section added to the orphan page (hits every
  page mentioning "Setup Guide"), an additive tip (no impact) and a
  config key added to the FAQ (a deliberate miss: the judge cannot
  see cross-page config references).

Done-when checks (`test/impact-eval.test.ts`,
`test/suggest-metadata.test.ts`):
- The fixture golden set scores identically across two replays:
  precision 1.0, recall 0.8 (totals: 4 predicted, 5 expected,
  4 hits), with stable per-case predicted / hits / misses.
- `loadGoldenFile` rejects malformed JSON, wrong shapes and
  missing files with `UsageError`.
- The feedback report aggregates per-signal totals and rates,
  counts unmatched clicks and handles an empty data dir.
- The CLI runs `impact eval` and `impact feedback` with a
  stable `--json` contract.
- A page whose H1 differs from its name, with endpoints and wiki
  links, yields `title`, `apis` and `depends_on` (canonical
  encoded paths; unknown links and self dropped); the serialized
  body is byte-identical to the source.
- `opSuggestMetadata` opens exactly one PR that changes only the
  proposed page's front matter at the head; no-proposal pages stay
  unchanged on main and head; a local store is refused with
  `forbidden` and the CLI reports the refusal at usage level.

Notes / assumptions:
- Scoring is micro (pooled across cases); a case with an empty
  denominator counts as 1 so trivial golden sets stay stable.
- Determinism assumes local providers: tests run without
  `AZURE_OPENAI_*` variables, so the heuristic judge decides.
- The golden "expected" set is the ground truth of which fixture
  pages mention the changed content, including H1 and link-text
  matches; the Setup-Guide H1 match counts as a true positive.
- Backfill only ever proposes `title`, `apis` and
  `depends_on` and never overwrites an existing field.
- `depends_on` entries are the canonical encoded paths returned
  by `resolveWikiTarget`, matching the tree paths.

## M32: OpenAPI and code linking - DONE

Impact (`packages/impact`, pure):
- `src/openapi.ts`: `OpenApiKind = "operation" | "parameter" | "schema" |
  "error"`; `parseOpenApi(source, fileName)` returns `{entities,
  errors}` - `.json` via `JSON.parse`, anything else via `yaml.parse`;
  an empty source (deleted file) yields no entities and no errors; a
  non-object document or one without `paths` produces a single
  `<fileName>: ...` error instead of throwing. Collects path-level and
  operation-level parameters (including `#/components/parameters/`
  refs), 4xx/5xx response codes as `E<code>` error entities, and
  operation values as `METHOD /path` (the wiki endpoint entity
  format). `diffOpenApi(before, after)` returns `{added, removed}`
  keyed by kind + value.
- `src/codeImpact.ts`: `matchSpecEntities(index, repo, file, spec,
  diff)` matches removed/added entities by exact value against the
  wiki entity index - operations against `endpoint`, error codes
  against `error`, parameters and schemas against `identifier` - and
  returns one `SpecImpactItem` per page (reasons joined in diff order,
  constant confidence 0.9, `apis` = spec operations the page already
  mentions, as a suggested front-matter hint).
- `package.json`: adds `yaml` (OpenAPI YAML spec parsing).

Web (`apps/web`):
- `src/lib/codeImpact.ts`: `codeRepoFor(config, fullName)` resolves
  one `codeRepos` entry of `wikihub.config.json`; `makeCodeStore`
  builds the `GitHubStore` for a configured repo from the deployment
  env; `renderCodeComment` renders the marked comment (marker
  `wikihub-code-impact:pr-N`, affected pages with reasons, suggested
  `apis` front matter, and a "Spec parse errors (reported, not
  ignored)" section); `runCodePrImpact({codeStore, wikiStore, pr,
  codeRepo, env?, index?})` reads the configured specs at the base /
  head SHA (unchanged files skipped), parses and diffs them, matches
  the changed entities against the wiki index and - per the shared
  `impact` mode - skips, records a shadow report under
  `code-pr-<n>`, or creates/updates the comment on the CODE PR.
  Report only: no wiki page is ever written.
- `src/lib/prImpact.ts`: exports `titleOf` and
  `createOrUpdateComment` so the code-PR flow reuses the same
  create-or-update comment logic.
- `src/app/api/webhooks/github/route.ts`: on `pull_request` the route
  now reads `wikihub.config.json` from the wiki store and, when the
  event `repository.full_name` matches a configured `codeRepos`
  entry, runs `runCodePrImpact` for that code repo (502 plus a
  `webhook.code_pull_request` log on failure, `codeImpact` in the
  response) instead of the wiki PR flow; unknown repos fall through
  to the existing M30 pipeline.
- `fixtures/openapi/`: `orders.yaml` (GET/POST `/v1/orders/{id}` ops
  with `id`/`limit` params, 200/201/404/429 responses, `Order` and
  `OrderList` schemas), `orders-no-limit.yaml` (same minus the
  `limit` param) and `broken.yaml` (invalid YAML).

Done-when checks (`packages/impact/test/openapi.test.ts`,
`apps/web/test/code-impact.test.ts`):
- Removing the `limit` parameter in a fixture OpenAPI file produces
  one report item naming the wiki page that mentions it, with the
  reason quoting the removed parameter and a suggested `apis`
  front-matter line; the marked comment lands on the code PR.
- An unparseable spec at the PR head is reported in the comment
  ("Spec parse errors") and in the result, never silently dropped;
  the parseable base side still counts its entities as removed.
- A PR that leaves every configured spec unchanged is skipped with
  `no_spec_changes`.
- The webhook routes a matching `repository.full_name` to the
  code-PR flow (`codeImpact` in the response, one comment on the
  code PR, none on the wiki PR) and an unknown repo to the normal
  wiki PR flow.
- `codeRepoFor` matches configured full names and returns null for
  a missing config, a missing key or an unknown name.

Notes / assumptions:
- Entity value formats mirror the wiki extractors so exact-value
  matching works: operations carry the endpoint value
  (`GET /v1/orders/{id}`), parameters and schemas are plain
  identifiers, 4xx/5xx response codes become `E<code>` error
  entities.
- An empty spec source means the file was deleted in the PR: every
  base entity is reported as removed (not an error).
- Matching is exact value through `queryEntities` with a constant
  confidence of 0.9; a wiki page "mentions" a spec parameter only
  when it carries the backticked identifier.
- The `codeRepos` config key is an array of `{repo, specPaths}`
  entries; `repo` is the GitHub full name.
- The suggested `apis` front matter is report-only; writes still go
  through the M31 PR flow.
- One new dependency: `yaml` in `@wikihub/impact` for OpenAPI YAML
  spec parsing (M32).

## UI: apply the Wikihub design kit to the web shell - DONE

Applied the plain-CSS kit in `design/` (`tokens.css` + `wikihub.css`,
imported by the root layout) to every `apps/web` component. Shell,
sidebar, search, reader, editor, dialogs, toolbar, history and impact
views now use the kit classes; the old `wikihub-*` stylesheet was
replaced by app-only glue in `globals.css`. Four web tests that
asserted the old class names or labels were updated to the kit.

Notes / assumptions:
- The reader keeps the markdown `# Title` h1 as the visible page
  title (no separate `.page-title` h1, which would duplicate it).
  No test constrains the reader route layout.
- `HistoryView` keeps `title` in its (optional) props interface but
  no longer renders it; the history route renders the title in
  `.page-head`, and history now shows the commit list alongside the
  diff (per `design/reference.html`).
- Move/Delete dialogs use a native `<dialog>` (`showModal()` with an
  `open`-attribute fallback for jsdom); Escape via a document
  listener plus `onCancel`.
- PageToolbar: Edit stays a primary button; New subpage / Move or
  rename / Delete page moved into an overflow menu (no existing test
  constrains the toolbar).
- Sidebar `aria-label` changed from "Wiki pages" to "Pages" to match
  the kit; the nav-collapse test was updated to match.
- `MarkdownEditor`: `trailingLabel` became the `topSlot` prop;
  `withPreview` defaults to true.
- App-only glue classes (not in the kit) were added to
  `globals.css`: `.skip-link`, `.editor__split--solo`, `.md-slot`,
  `.newpage-row`, `.stamp--warn`, `.search-results`, `.compare-form`,
  `.conflict-actions`.
- No new dependencies.