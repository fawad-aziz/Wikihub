# PRD - Section 4

4. Content contract (the ADO wiki layout)
This section is the most important one for the coding agent: it defines the file rules that
core must implement exactly. The rules below come from how ADO provisioned wikis are
laid out; milestone M1 must confirm the title and filename encoding table against a real
exported wiki in fixtures/ before anything else is built on it.
wiki-repo/
  Home.md                  # a root page
  .order                   # root page order, one name per line
  Setup-Guide.md           # page "Setup Guide"
  Setup-Guide/             # folder holds sub-pages of "Setup Guide"
    .order
    Windows.md
    Linux.md
  .attachments/            # all images and files
    diagram-1.png
  redirects.json           # added by Wikihub: old pageId or URL to new path
  wikihub.config.json      # added by Wikihub: wiki name, default branch, 
settings
Rules
1. A page is <encoded title>.md. Its sub-pages live in a folder with the same encoded
name, next to the file.
2. .order lists page names (without .md), one per line. Pages missing from .order sort
after the listed ones, alphabetically.
3. Titles map to filenames: a space becomes -, and a literal - becomes %2D. Other
special characters are percent-encoded (the agent must verify the exact set, for
example : < > * ? | ", against the fixtures and Microsoft documentation).
4. Attachments live in .attachments/ at the repo root and are referenced as
/.attachments/<file> or by relative path.
5. Decoding then encoding any filename must give the original filename. This round trip is
a tested invariant.
6. redirects.json and wikihub.config.json are Wikihub additions. ADO ignores
them, so the repo stays importable back into ADO.
Markdown features that must render
