---
name: wiki-read
description: Read pages from a Wikihub wiki through the wikihub CLI. Use when the user asks what the wiki says, or when the agent needs wiki context.
---

# wiki-read

Answer questions about wiki content using `wikihub read`, `wikihub tree`
and `wikihub search`. The skill never touches wiki files or Git directly;
every access goes through the CLI.

## When to use

- The user asks what the wiki says, or for the content of a specific page.
- Another task needs wiki context (for example, wiki-create choosing a parent).

Must do: resolve by title or path, use `tree` to disambiguate, return the
page content together with its `path`, and follow links one level deep only
when asked.
Must not do: guess content you did not read.

## Procedure

1. `wikihub tree --json` - orient yourself; note the candidate paths.
2. `wikihub read <path or title or pageId> --json` - read the page. The
   result carries `path`, `title`, `content`, `sha`, `children[]`.
3. If the reference is ambiguous or unknown, disambiguate with `tree` (or
   `wikihub search <query...> --json` for a keyword) and read again.
4. When the user asks to follow links, read the linked pages one level deep
   and cite each page by its `path`.

## Examples

1. "What does our onboarding process look like?"
   ```
   wikihub tree --json
   wikihub read "Onboarding" --json
   ```
   Resolves to path `Team-Handbook/Onboarding`; answer from `content`.

2. "Show me the Windows setup guide."
   ```
   wikihub read "Setup-Guide/Windows" --json
   ```
   A path reference returns the nested page directly.

3. "What mentions the CI pipeline?"
   ```
   wikihub search "CI pipeline" --json
   wikihub read "CI-Pipeline" --json
   ```
   Answer from the top results, citing each page's `path`.

## Failure handling

- `not_found` (exit 1): the reference did not resolve. Run
  `wikihub tree --json` (or `search` for a keyword), pick the real path or
  title, and retry once. If it is still not found, say so - never guess
  content.
- `conflict` (exit 2): cannot happen from a read. If you see it, a write
  from another skill interfered; stop, re-read the page fresh, and continue
  from the new content.
- `invalid_title` (exit 3): belongs to wiki-create, not to this skill. Do
  not retry the read; check that you are running the right command.