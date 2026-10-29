# PRD - Section 5

5. Functional requirements
Each requirement has an ID so milestones can cite it. P0 is required for the first usable
release, P1 for parity with daily ADO use, P2 is deferred.
P0: first usable release
FeatureNotes
GitHub-flavoured MarkdownTables, task lists, strikethrough, fenced code with
language
[[_TOC_]]Table of contents for the page
[[_TOSP_]]Table of sub-pages
MermaidBoth ```mermaid fences and the ADO :::
mermaid block form
Image size![alt](path =500x) and =500x300
Math$inline$ and $$block$$
HTMLAllowed, but sanitised with an allowlist
YAML front matterParsed and kept, never dropped on save
Page linksRelative, absolute-path, and ADO ?pageId= style
links
IDRequirement
FR-01Page tree sidebar built from files and .order,
expandable, current page highlighted
FR-02Render a page with all Markdown features in
section 4
FR-03Deep links by path. Unknown paths show a 404
with search suggestions
FR-04Create a page under a parent: validates the title,
creates the file and folder, updates .order
P1: parity and polish
IDRequirement
FR-05Edit a page in a Markdown editor with live preview.
Save creates a commit authored as the signed-in
user
FR-06Rename or move a page: moves the file and folder,
updates .order, rewrites inbound links, in one
commit
FR-07Delete a page, with a confirmation that names its
sub-pages
FR-08Reorder sibling pages by drag and drop, written to
.order
FR-09Paste or upload images and files into
.attachments/ while editing
FR-10Sign in with Entra ID. Roles Reader, Contributor,
Admin map to Entra groups
FR-11Full-text search across titles and content with
highlighted snippets
FR-12Page history from Git log, with a diff between two
revisions
FR-13Conflict detection on save: show the newer version
and let the user merge
IDRequirement
FR-20Editor toolbar (bold, link, table, code, image)
FR-21Breadcrumbs and an on-page table of contents
pane
FR-22Backlinks: pages that link to this page
FR-23Serve redirects.json so old ADO ?pageId= and
_wiki URLs land on the right page
FR-24Dark mode and a usable mobile layout
P2: deferred
Page comments, page visit counts, @mention resolution, page templates, Azure AI Search
with semantic ranking, live co-editing.
