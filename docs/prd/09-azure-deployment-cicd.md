# PRD - Section 9

9. Azure deployment and CI/CD
The default target is Azure Container Apps: it runs the web app as a container, scales to
zero in dev, and keeps the setup small. App Service is an acceptable substitute if your
team already runs it.
IDAreaRequirement
NF-05AuthEntra ID sign-in. Roles come from group claims.
Every write route checks the role server-side
NF-06PerformanceCached page p95 under 1 s, cold page under 2.5 s,
tree load under 500 ms for 5,000 pages
NF-07ScaleDesigned for up to 5,000 pages and 200 concurrent
readers per wiki on one small container instance
NF-08ReliabilityGit is the backup. A scheduled job mirrors each
repo to a second location. GitHub API failure shows
cached content read-only, not an error page
NF-09AccessibilityWCAG 2.1 AA: keyboard navigation, focus states,
contrast, labelled controls
NF-10ObservabilityStructured JSON logs with request ID, Application
Insights traces, and counters for saves, conflicts,
GitHub API calls and rate-limit remaining
NF-11Qualitycore and markdown at 90% or higher line
coverage. Storage contract tests run against both
stores. Every milestone ends with pnpm verify
green
NF-12BrowsersCurrent Edge, Chrome, Safari and Firefox. Mobile
reading works, mobile editing is best effort
NF-13MaintainabilityNo file over 400 lines and no function over 60 lines
without a written reason. Public functions have
doc comments
CI/CD (GitHub Actions)
1. Pull request: install, pnpm verify (lint, typecheck, tests), build the image, run the
Bicep what-if.
2. Merge to main: build and push the image, deploy to dev, run a smoke test against the
deployed URL.
3. Release tag: deploy to prod after an approval on the GitHub environment.
4. Azure login uses OIDC federated credentials, never stored client secrets.
GitHub App setup (documented as a runbook in M21)
Create one GitHub App per environment. Install it only on the wiki repositories.
Subscribe to the push event and point the webhook at /api/webhooks/github,
verified with the webhook secret.
Use installation tokens, cached until shortly before they expire.
ComponentAzure serviceNotes
Web app and APIContainer AppsOne container image built from
apps/web
Image registryAzure Container RegistryImages tagged with the Git SHA
Identity for usersEntra ID app registrationGroup claims for roles
Identity for the appManaged identityReads Key Vault, no stored
passwords
SecretsKey VaultGitHub App private key and
webhook secret
MonitoringApplication Insights and Log
Analytics
Logs, traces, alerts
Edge (optional)Front DoorCustom domain, WAF, caching of
static assets
Infrastructure as
code
Bicep in infra/Parameter files for dev and prod
