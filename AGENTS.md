# Wikihub - Working Agreement

Wikihub is a self-hosted replica of Azure DevOps Wiki. Markdown pages live in a
GitHub repo using the exact ADO provisioned-wiki layout (encoded-title files,
same-name folders, .order files, .attachments/). A Next.js app on Azure reads and
edits pages, and AI agents read/create/update pages through three skills that call
the same `wikihub` CLI as everything else. Every write is one atomic Git commit
through the shared `core` + `storage` packages, so browser and agent edits obey
identical naming, ordering and link rules.

## Rules

- Work on one milestone at a time; do not start the next one.
- Write the tests first, from the milestone's "Done when" list. Make them fail, then pass.
- Touch only the packages the milestone names. If another package needs a change,
  stop and record it in docs/progress.md under "Requests".
- Keep files under 400 lines and functions under 60 lines. Split instead of growing.
- No new dependency without a one-line reason in the commit message.
- `core` and `markdown` stay free of I/O. Network and disk access belong in `storage` only.
- Never invent an ADO or GitHub API behaviour. If unsure, write a test against the
  fixture or a mocked response and state the assumption in docs/progress.md.
- Finish with `pnpm verify` green and one commit titled `M<number>: <name>`.
- If a milestone cannot be finished in one session, stop at a green state and report
  what is left, rather than leaving broken code.

## Layout

- packages/core - pure functions: title/filename codec, .order, tree, links, lint
- packages/storage - WikiStore interface, LocalFsStore, GitHubStore
- packages/markdown - Markdown to HTML with ADO extensions and sanitising
- packages/cli - the `wikihub` command
- apps/web - Next.js reader/editor
- skills/ - wiki-read, wiki-create, wiki-update SKILL.md folders
- infra/ - Bicep, Dockerfile, deploy workflows
- fixtures/sample-wiki - the realistic ADO wiki every test uses
- docs/prd - the PRD, split per section and per milestone
