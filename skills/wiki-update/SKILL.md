---
name: wiki-update
description: Update an existing page in a Wikihub wiki through the wikihub CLI. Use when the user asks to change an existing page.
---

# wiki-update

Change an existing page in one atomic commit with `wikihub update`,
guarded by `--if-sha`. The skill never touches wiki files or Git directly.

## When to use

- The user asks to change an existing page.

Must do: `read` first and keep the returned `sha`, change only what was
asked, pass `--if-sha`, and on `conflict` re-read and redo the edit on the
fresh content.
Must not do: rewrite the whole page when a small edit is asked, or drop
front matter, links or attachment references.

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

1. `wikihub read <path or title or pageId> --json` - keep `content` and
   `sha`.
2. Change only the requested part of `content`; keep everything else
   byte-for-byte (front matter, links, attachment references).
3. Write the new full body to a temp file **outside the wiki folder**.
4. Run:
   ```
   wikihub update <path> --content-file <F> --if-sha <SHA> [--pr] \
     --message '<summary> (for: <user>)
   Agent: wikihub-skill' --json
   ```
5. Report the new `sha`, plus `commit` or `pr`.

## Examples

1. "In the FAQ, say 'sanitiser allowlist' instead of 'sanitize allowlist'."
   ```
   wikihub read "FAQ" --json
   # change that one line in the returned content
   wikihub update "FAQ" --content-file /tmp/faq.md --if-sha <sha from step 1> \
     --pr --message 'Update page "FAQ" (for: Alice)
   Agent: wikihub-skill' --json
   ```

2. The same edit, but someone else saved the FAQ in the meantime.
   ```
   wikihub update "FAQ" --content-file /tmp/faq.md --if-sha <stale sha> --json
   # exit 2: {"error": "conflict", "details": {"currentSha": "...", ...}}
   wikihub read "FAQ" --json
   # redo the one-line edit on the fresh content, then:
   wikihub update "FAQ" --content-file /tmp/faq2.md --if-sha <fresh sha> \
     --pr --message 'Update page "FAQ" (for: Alice)
   Agent: wikihub-skill' --json
   ```
   The retry keeps both the other person's change and yours.

## Failure handling

- `not_found` (exit 1): the page reference did not resolve. Run
  `wikihub tree --json` (or `search`) to find the right path or title,
  then re-read.
- `conflict` (exit 2): the page changed since you read it. The error's
  `details.currentSha` is the live sha. Re-read, redo only your edit on the
  fresh content, and retry with the fresh `--if-sha`. Never force an
  overwrite.
- `invalid_title` (exit 3): does not apply to `update` (it sets no new
  title). If you see it, the reference was misparsed - check the path.