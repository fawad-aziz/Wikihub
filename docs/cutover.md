# Cutover: ADO Wiki -> Wikihub (pilot wiki)

How to take the pilot wiki from the ADO parallel-run onto Wikihub. The
parallel run is: ADO stays the source of truth, the scheduled
`import-delta` workflow (`.github/workflows/import-delta.yml`, IM-09)
replays every ADO change into the GitHub-backed Wikihub wiki roughly every
30 minutes, and users are pointed at both during the transition.

## Preconditions

- The scheduled delta import has run clean for at least one full business
  week (reports in the `import-report` workflow artifact show no new
  unresolved references, IM-03).
- `pnpm verify` and `pnpm infra-check` are green on the deployment
  commit.
- Every ADO wiki deep link that is in active use is reachable on Wikihub
  (paths and `?pageId=` links), including via `redirects.json` where a
  page moved during the import.
- Readers, contributors and the import bot all have working Entra
  identities in the app registration.

## Step 1 - Freeze ADO

1. Announce the freeze to the team (two working days' notice).
2. In ADO, change the wiki repository's permissions so only the import
   bot's identity (and project administrators) can push; everyone else
   becomes read-only. This is a permissions change, not a deletion.
3. Record the freeze commit: `git -C <ado-clone> rev-parse HEAD` and keep
   the SHA in the cutover record. Every later delta step is measured
   against it.

## Step 2 - Final delta

1. Trigger the import manually (no waiting for the next cron tick):
   `pnpm --filter @wikihub/cli wikihub import ado --source <ADO_WIKI_URL> --delta --apply`
   with `WIKIHUB_ADO_TOKEN`, `WIKIHUB_GITHUB_REPOS` and the target wiki
   configured (the same environment the scheduled workflow uses).
2. Read `report.md`: the delta must end at the freeze SHA recorded in
   Step 1 (the `import-source: sha` trailer on the import commit says so).
3. Confirm the report shows zero unresolved references and zero new large
   files. Any finding means ADO changed after the freeze or the importer
   missed a page - stop and fix before the flip.
4. Run `wikihub lint` on the target wiki and fix or waive every finding.

## Step 3 - Flip

1. Point the team at the Wikihub URL (the ADO wiki keeps serving
   read-only; nothing is deleted).
2. If the ADO wiki URL must keep working, keep the ADO wiki enabled in
   read-only mode and add a banner/notice that editing has moved; do not
   attempt to 301 every ADO page URL from ADO itself.
3. Disable the scheduled `import-delta` workflow (Settings -> Actions ->
   workflows -> Disable) so the mirror is no longer refreshed.

## Step 4 - Redirects

- Wikihub already resolves ADO deep links two ways, both exercised by
  tests: wiki-relative paths (the ADO path layout is preserved by the
  importer) and `?pageId=<id>` links via `redirects.json`, which the
  importer generates for every moved or renamed page.
- For the few bookmarks that use the full ADO URL, publish the mapping
  `https://dev.azure.com/<org>/<project>/_wiki/wikis/<wiki>/pageId/<id>`
  -> the Wikihub equivalent; a reverse proxy in front of the ADO host can
  serve 301s for those exact URLs if the team needs hard redirects.
- Do not delete `redirects.json` or the ADO wiki until a full quarter has
  passed with no broken-link reports.

## Step 5 - Validation checks

Run these on the deployed Wikihub URL after the flip (same list the
deploy workflows smoke-test, extended for the pilot):

- [ ] `GET /healthz` returns 200.
- [ ] `GET /` redirects to the wiki Home and renders the full sidebar.
- [ ] A known nested page renders (title, content, attachment image with
      width/height, backlinks).
- [ ] An ADO `?pageId=` deep link for a page that moved during the import
      lands on the new page.
- [ ] Search returns the expected page with a highlighted snippet.
- [ ] A Reader can browse but every write (save, create, move, delete,
      reorder, attachment upload) is refused with 403.
- [ ] A Contributor can save an edit; the commit author is the user's
      Entra identity; a concurrent edit surfaces the conflict dialog.
- [ ] The webhook secret is set and a test push clears the caches
      (second replica sees the change without a restart).
- [ ] Structured JSON logs show the request IDs and counters for the
      saves performed in this check.

## Rollback

- Before the freeze: nothing to roll back; stop the workflow and delete
  the mirror repo.
- After the flip: re-enable the ADO wiki's write permissions and point
  the team back; Wikihub keeps serving read-only in the meantime. The
  GitHub repo is never deleted during rollback.

## Dry-run record (M23)

Steps 2-4 were dry-run locally on 2026-10-30, using
`fixtures/sample-wiki` as the ADO-side stand-in. Setup: the fixture
was copied to `.m23-dryrun/ado`, `git init`-ed and committed (the
freeze commit); `.m23-dryrun/target` was a fresh git repo seeded only
with `wikihub.config.json`. Import commands (PowerShell, from the
repo root):

    $env:WIKIHUB_REPO = "C:\saas\wiki-clone\.m23-dryrun\target"
    $env:WIKIHUB_AUTHOR_NAME = "Cutover Dry-Run"
    $env:WIKIHUB_AUTHOR_EMAIL = "cutover@wikihub.local"
    pnpm --filter @wikihub/cli wikihub import ado --source "C:\saas\wiki-clone\.m23-dryrun\ado" --delta --apply --out "C:\saas\wiki-clone\.m23-dryrun\report1"

Results:

- First run (empty target) is the full import: 1 commit,
  `Import from ADO wiki (full) (import-source: 23f9bc6c2bd5...)` -
  17 pages, 4 attachments, matching the freeze commit.
- The report (`report1/report.md`) listed 5 findings, all seeded by
  the fixture: two broken `?pageId=` links (12345, 67890 are not in
  `redirects.json`), one unresolved user mention, one orphan
  attachment and one orphan page. In a real cutover these would block
  the flip (Step 2.3) until fixed or waived.
- A second `--delta` run against the unchanged source produced
  `0 commit(s) [delta] (no-op)`.
- After one simulated post-freeze ADO edit (commit 980cc82), the
  third `--delta` run produced exactly one commit:
  `Import delta from ADO wiki (23f9bc6..980cc82)
  (import-source: 980cc823215d...)`.
- `wikihub lint` on the target reported `2 error(s), 2 warning(s)` -
  the fixture's seeded findings block exactly as Step 2.4 requires.
