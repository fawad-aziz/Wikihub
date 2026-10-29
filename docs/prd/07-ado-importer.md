# PRD - Section 7

7. ADO importer
The importer is a CLI command (wikihub import ado) built on core, so it follows the
same naming and link rules as everything else. It is re-runnable, because a trial import, a
parallel run and a final cutover sync all use it.
Pipeline
1. Fetch. Clone https://dev.azure.com/{org}/{project}/_git/{project}.wiki (or a
code-published wiki folder) using an Entra token or PAT. Call the Wikis and Pages REST
APIs to save a map of page ID to path.
2. Report (dry run, default). Write report.json and a readable report.md: page count,
attachment sizes, broken links, unsupported syntax, orphan files not in .order, case-
collision names, over-long paths, and secret-scan findings.
3. Transform. Rewrite links and syntax where needed, resolve @<GUID> mentions to
names, rewrite #1234 work item references to full ADO URLs.
4. Write. Push to the target GitHub repo, preserving history by default. Generate
redirects.json from the page ID map.
5. Verify. Re-run lint, compare page counts, and run a link check.
Requirements
IDRequirement
IM-01Dry run is the default. Writing needs an explicit --
apply
IM-02Running twice on unchanged input produces no
new commits
