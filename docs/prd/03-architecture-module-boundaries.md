# PRD - Section 3

3. Architecture and module boundaries
One rule drives the design: the web app, the CLI and the skills all write through the same
core and storage packages, so a page created by an agent follows exactly the same
naming, ordering and link rules as one created in the browser.
The repo is a pnpm monorepo in strict TypeScript. Small packages with narrow interfaces
matter here because a local model works best when one package fits in its context
window.
People and agents enter through different front doors, but every write passes through
the same shared rules and one storage interface. GitHub is the real store, and a local Git
folder stands in for it in tests and development.
DecisionChoice
Stack (assumption)TypeScript monorepo: Next.js web app, shared
core library, CLI
architecture layers · 2 front doors, 1 storage layer
Design rules
core and markdown import nothing from storage, cli or web.
Writes use the Git Data API (blobs, tree, commit, ref update) so a rename touching
several files is one atomic commit.
Every write carries the blob or commit SHA it was based on. A mismatch returns a
conflict error and never overwrites.
Reads and rendered pages are cached by commit SHA. A GitHub push webhook clears
the cache, which also protects the GitHub API rate limit.
Search starts as an in-process index (for example MiniSearch) rebuilt from the tree on
each new commit. Azure AI Search is a later option.
The browser never holds a GitHub token. The server acts through a GitHub App
installation and records the signed-in user as the commit author.
PackageResponsibilityI/O?
packages/coreTitle to filename codec, .order parse and
write, page tree building, link rewriting, lint
rules
None, pure
functions
packages/storageWikiStore interface plus LocalFsStore
(tests, dev) and GitHubStore (GitHub App,
Git Data API)
Disk, network
packages/markdownMarkdown to HTML pipeline with ADO
extensions and sanitising
None
packages/cliwikihub command: read, tree, search, create,
update, move, delete, lint, import
Via storage
apps/webNext.js app: reader, editor, search, history,
auth
Via storage
skills/wiki-read, wiki-create, wiki-update skill
folders that call the CLI
Via CLI
infra/Bicep templates, Dockerfile, deploy workflowNone
fixtures/A realistic sample ADO wiki repo used by
every test
None
