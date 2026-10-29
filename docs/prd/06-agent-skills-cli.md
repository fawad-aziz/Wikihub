# PRD - Section 6

6. Agent skills and the shared CLI
The skills are thin. Each one is a SKILL.md that teaches an agent when and how to call the
wikihub CLI, and the CLI is a thin wrapper over core and storage. The skills never
touch files or Git directly.
CLI contract. Every command accepts --wiki <name> and --json. With --json, stdout
is one JSON object and nothing else.
IDRequirement
FR-25PR mode: an edit opens a branch and pull request
instead of committing to the default branch.
Configurable per wiki and per role
FR-26Multiple wikis, each its own repo, with a switcher
FR-27Print view and PDF export of a page
CommandPurposeKey output fields
wikihub tree [--path P] [-
-depth N]
List the page treepath, title, children[]
wikihub read <path or
title or pageId>
Read one pagepath, title, content,
sha, children[]
wikihub search <query> [--
limit N]
Find pagespath, title, snippet,
score
wikihub create --parent P
--title T --content-file F
[--after SIBLING] [--pr]
Create a pagepath, sha, commit or pr
wikihub update <path> --
content-file F --if-sha S
[--message M] [--pr]
Replace a page bodypath, sha, commit or pr
Errors are JSON with a stable code (not_found, conflict, invalid_title,
forbidden, rate_limited) and a non-zero exit code. A conflict includes the current
sha so the caller can re-read and retry.
The three skills
Safety defaults for agent writes
Agent writes use PR mode unless the wiki's config opts into direct commits.
CommandPurposeKey output fields
wikihub move <path> --to P
[--title T]
Rename or move, rewrite
links
moved[], rewritten[],
commit
wikihub delete <path>Delete a pagedeleted[], commit
wikihub lintCheck names, .order,
links, attachments
issues[]
SkillUse whenMust doMust not do
wiki-
read
The user asks what
the wiki says, or the
agent needs context
Resolve by title or path,
use tree to
disambiguate, return page
content with its path,
follow links one level
when asked
Guess content it did not
read
wiki-
create
The user asks for a
new page or section
Run tree first to choose
the parent, validate the
title, write content to a
temp file, pass --parent
and --after, report the
new path
Overwrite an existing
page, invent a parent
that does not exist
wiki-
update
The user asks to
change an existing
page
read first and keep the
returned sha, change
only what was asked,
pass --if-sha, on
conflict re-read and
redo
Rewrite the whole page
when a small edit is
asked, drop front matter
or attachments
Commit messages end with an Agent: wikihub-skill trailer and name the
requesting user.
A write outside the wiki folder, or to .git, is rejected in core, not left to the skill.
Each skill ships with a few worked examples and a failure-handling section in its
SKILL.md.
A later option is to wrap the same CLI as an MCP server so other agent clients can use it
without the skill files.
