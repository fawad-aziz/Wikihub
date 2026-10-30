---
name: wiki-create
description: Create a new page in a Wikihub wiki through the wikihub CLI. Use when the user asks for a new page or section.
---

# wiki-create

Create one new page in the wiki as a single atomic commit using
`wikihub create`. The skill never touches wiki files or Git directly.

## When to use

- The user asks for a new page, or a new section that belongs on its own
  page.

Must do: run `tree` first to choose the parent, validate the title, write
the content to a temp file, pass `--parent` (and `--after` when an ordering
is requested), and report the new `path`.
Must not do: overwrite an existing page, or invent a parent that does not
exist.

## Safety default: PR mode

Agent writes use PR mode unless the wiki opts into direct commits. Read
`wikihub.config.json` at the wiki root: when `"prMode"` is explicitly
`false`, commit directly; otherwise (missing or `true`) pass `--pr`. A
store without PR support (for example a local repo) commits directly and
adds a `warning` to the JSON - surface that warning to the user.

Commit messages must name the requesting user in the subject and end with
the trailer `Agent: wikihub-skill`:

```
<summary> (for: <user>)
Agent: wikihub-skill
```

## Procedure

1. `wikihub tree --json` - choose a parent that exists (a path or a title).
   If no sensible parent exists, ask; do not invent one.
2. Choose a title: no path separators or other disallowed characters;
   `wikihub` validates it and reports `invalid_title` with a `reason`.
3. Write the full page markdown to a temp file **outside the wiki folder**.
4. Run:
   ```
   wikihub create --parent <P> --title <T> --content-file <F> [--after <SIBLING>] [--pr] \
     --message '<summary> (for: <user>)
   Agent: wikihub-skill' --json
   ```
   (For a top-level page pass `--parent ""`.)
5. Report the returned `path`, plus `commit` or `pr`.

## Examples

1. "Add a page about our release process under the team handbook."
   ```
   wikihub tree --json
   # the parent is "Team-Handbook"
   wikihub create --parent "Team-Handbook" --title "Release Process" \
     --content-file /tmp/release-process.md --pr \
     --message 'Create page "Release Process" (for: Alice)
   Agent: wikihub-skill' --json
   ```
   Returns `{"path": "Team-Handbook/Release-Process", ...}` - report it.

2. "Add a vacation notes page under the team handbook, after Onboarding."
   ```
   wikihub create --parent "Team-Handbook" --title "Vacation Notes" \
     --after "Onboarding" --content-file /tmp/vacation.md --pr \
     --message 'Create page "Vacation Notes" (for: Bob)
   Agent: wikihub-skill' --json
   ```

3. A wiki whose `wikihub.config.json` sets `"prMode": false` (direct
   commits opted in): omit `--pr`.
   ```
   wikihub create --parent "" --title "Status" --content-file /tmp/status.md \
     --message 'Create page "Status" (for: Carol)
   Agent: wikihub-skill' --json
   ```

## Failure handling

- `not_found` (exit 1): the `--parent` reference did not resolve. Re-run
  `wikihub tree --json`, pick a parent that exists, and retry.
- `conflict` (exit 2): a page with that title already exists under that
  parent (or the tree changed under you). Re-run `wikihub tree --json`; if
  the page exists, do not overwrite it - tell the user, and if they want a
  change, use wiki-update instead.
- `invalid_title` (exit 3): the title has a disallowed character; the error
  carries a `reason`. Fix the title according to the reason and retry.