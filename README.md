# Wikihub

A self-hosted replica of Azure DevOps Wiki. Markdown pages live in a GitHub
repo using the exact ADO provisioned-wiki layout (encoded-title files,
same-name folders, `.order` files, `.attachments/`). A Next.js app on Azure
reads and edits pages, and AI agents read, create and update pages through
three skills - all through the one `wikihub` CLI.

An ADO provisioned wiki is just a Git repo of Markdown, so content moves in
and out of ADO with almost no conversion, and every edit - from the browser
or from an agent - is one atomic Git commit made through the shared
`core` + `storage` packages, so both sides obey identical naming, ordering
and link rules.

## Repo layout

| Path                   | What it is                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------ |
| `packages/core`        | Pure functions: title/filename codec, `.order`, tree, links, lint (no I/O)                       |
| `packages/storage`     | `WikiStore` interface plus `LocalFsStore` and `GitHubStore` (all disk/network I/O)               |
| `packages/markdown`    | Markdown to HTML with ADO extensions (mentions, work items, attachments) and sanitising (no I/O) |
| `packages/impact`      | Impact analysis: entities, SQLite index, hybrid retrieval, judge, OpenAPI parsing                |
| `packages/cli`         | The `wikihub` command, shared by the web app and the agent skills                                |
| `apps/web`             | Next.js reader/editor: sidebar tree, drag-and-drop reorder, markdown editor, impact panel        |
| `skills/`              | `wiki-read`, `wiki-create`, `wiki-update` - agent skills that wrap the CLI                       |
| `infra/`               | Bicep (dev/prod), Dockerfile, deploy workflows - see `infra/README.md`                           |
| `fixtures/sample-wiki` | A realistic ADO wiki layout used as the test fixture                                             |
| `docs/prd/`            | The PRD, split per section and per milestone; `docs/progress.md` tracks status                   |

## Getting started

Requires Node 22 (see .nvmrc) and pnpm 9 (pinned in the root package.json).

```sh
pnpm install
pnpm verify   # lint + typecheck + all unit tests
pnpm web      # web app on http://localhost:3000
```

With no explicit store configuration, development mode seeds a scratch local
repo from `fixtures/sample-wiki`, so `pnpm web` works out of the box.

To sign in locally, set a development-only bypass role (refused in
production). The role must exist in the wiki's `wikihub.config.json`
`roles` table (`reader`, `contributor` or `admin` in the seeded sample):

```sh
$env:WIKIHUB_DEV_ROLE = "contributor"   # PowerShell; bash: export WIKIHUB_DEV_ROLE=contributor
pnpm web
```

To point the app (or the CLI) at a real wiki, set the same env vars both use:

| Variable                                                                         | Meaning                                                                               |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `WIKIHUB_REPO`                                                                   | Directory of a single local wiki repo                                                 |
| `WIKIHUB_LOCAL_REPOS`                                                            | JSON map of wiki name to local directory                                              |
| `WIKIHUB_GITHUB_REPOS`                                                           | JSON map of wiki name to `owner/repo` (GitHub mode)                                   |
| `WIKIHUB_WIKI`                                                                   | Which wiki to select when several are configured                                      |
| `WIKIHUB_DEV_ROLE`                                                               | Development-only sign-in bypass; must exist in the wiki config `roles` table          |
| `WIKIHUB_SESSION_SECRET`                                                         | Secret for signing session and state tokens (dev fallback outside production)         |
| `WIKIHUB_ENTRA_TENANT_ID`, `WIKIHUB_ENTRA_CLIENT_ID`                             | Entra ID application used for real sign-in                                            |
| `WIKIHUB_WEBHOOK_SECRET`                                                         | Shared secret for GitHub webhook updates (web)                                        |
| `WIKIHUB_IMPACT_DATA`                                                            | Data dir for shadow impact reports and feedback (web + CLI)                           |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_EMBED_DEPLOYMENT` | Optional hosted judge and embeddings for impact analysis (local heuristics otherwise) |

## CLI

```sh
pnpm cli wikihub tree
pnpm cli wikihub read Architecture-Overview
```

| Command                                                           | Does                                                                      |
| ----------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `tree [--path P] [-depth N]`                                      | List the page tree                                                        |
| `read <path\|title\|pageId>`                                      | Read one page                                                             |
| `create --parent P --title T --content-file F [--after S] [--pr]` | Create a page                                                             |
| `update <path> --content-file F --if-sha S [--message M] [--pr]`  | Update a page (optimistic concurrency)                                    |
| `move <path> --to P [--title T]`                                  | Move/rename; inbound links are fixed                                      |
| `delete <path>`                                                   | Delete a page                                                             |
| `search <query...>`                                               | Full-text search across titles and content                                |
| `lint`                                                            | Check naming, `.order`, links and attachments                             |
| `import ado --source <path\|url> [--apply]`                       | ADO import: dry-run report by default; `--apply` writes through the store |
| `impact <path> [--from-ref R]`                                    | Which pages a change to this page may affect                              |
| `impact eval --golden FILE`                                       | Replay a golden set; print precision and recall                           |
| `impact feedback [--data-dir D]`                                  | Editor panel feedback aggregated by retrieval signal                      |
| `impact suggest-metadata [--path P]`                              | Open a PR proposing `title`, `apis` and `depends_on` front matter         |

Global flags: `--wiki NAME` to pick a wiki, `--json` for a single JSON object
on stdout. Exit codes: 0 ok, 1 not_found, 2 conflict, 3 invalid_title,
4 forbidden, 5 rate_limited, 6 usage, 7 lint errors, 9 internal error.
Run `wikihub --help` for the full reference.

## Agent skills

`skills/` holds three skills, each a `SKILL.md` that instructs the agent to
call the same `wikihub` CLI the web app uses:

- `wiki-read` - read pages, the tree, and search.
- `wiki-create` - create pages in the right place.
- `wiki-update` - update, move and delete pages with conflict handling.

Every skill write lands as a commit (or PR) with an agent marker in the
message, so all agent edits are traceable in Git history.

## ADO import

`wikihub import ado` takes a local ADO wiki export or a source URL and first
produces a dry-run report that lists every unsupported-syntax or broken-link
case; `--apply` then writes the converted pages through the wiki store.

## Front matter and templates

Pages carry a small `---` front matter block. Known fields: `title`,
`component`, `apis`, `depends_on`, `version`, `owner` and `template`
(provenance only). Unknown fields are preserved verbatim and the body is
always kept byte-identical. The new-page form offers four templates -
`feature`, `bug`, `api-change` and `supportability` - as suggested
starting points, never forced.

## Impact analysis

Impact analysis answers "if this page (or this API spec) changes, which
other pages are affected?" and is report-only: it never writes a page.

- **Entities and index** - every page is mined for endpoints
  (`GET /v1/...`), error codes, config keys, identifiers and headings;
  the results plus the wiki link graph live in a SQLite index that
  updates incrementally.
- **Retrieval and judgement** - a change is matched against the index
  with hybrid keyword + embedding search, then each candidate gets a
  verdict with a confidence (Azure OpenAI when configured, otherwise a
  deterministic local heuristic).

Surfaces:

- The editor shows the report live while you edit.
- On GitHub, the `pull_request` webhook posts one marked
  (`wikihub-impact:pr-N`) comment with the affected pages; it is
  created once and updated on later events.
- A PR in a code repo listed under `codeRepos` in
  `wikihub.config.json` that changes a watched OpenAPI spec (JSON or
  YAML) gets the same report on the **code** PR
  (`wikihub-code-impact:pr-N`), including any spec parse errors -
  unparseable specs are reported, never ignored.

Mode is the `impact` key in `wikihub.config.json`: `off`, `shadow` or
`on` (default `on` outside production, `shadow` in production). In
`shadow` mode reports are written as JSON lines to `WIKIHUB_IMPACT_DATA`
and nothing is posted. `wikihub impact eval --golden <file>` replays a
golden set and prints precision/recall; `impact feedback` aggregates
the editor panel's click feedback by retrieval signal; `impact
suggest-metadata` opens a single PR backfilling `title`, `apis` and
`depends_on` on pages that lack them.

## Development

| Command            | Does                                                   |
| ------------------ | ------------------------------------------------------ |
| `pnpm verify`      | Lint (ESLint + Prettier) + typecheck + all unit tests  |
| `pnpm lint:fix`    | Auto-fix lint and formatting issues                    |
| `pnpm test`        | Unit tests for all packages                            |
| `pnpm e2e`         | Playwright suite for the web app (uses a scratch repo) |
| `pnpm skill-eval`  | Evaluate the agent skills against the fixture wiki     |
| `pnpm infra-check` | Validate the infrastructure definitions                |
| `pnpm loadtest`    | Load-test the web app                                  |

Working conventions live in `AGENTS.md`: files under 400 lines, functions
under 60, `core` and `markdown` stay I/O-free, one milestone at a time, and
`pnpm verify` green before any commit.

## Deployment

`infra/` contains the Bicep templates (dev and prod), the container
`Dockerfile` and the CI/CD workflow. See `infra/README.md` for deployment
details.
