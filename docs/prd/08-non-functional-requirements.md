# PRD - Section 8

8. Non-functional requirements
IDRequirement
IM-03Nothing is dropped silently. Every skipped or
altered item appears in the report
IM-04A secret scan runs over the full history before any
push. Findings block the push unless overridden
IM-05History is preserved by default. A --squash option
makes one initial commit
IM-06Author mapping supports a .mailmap file
IM-07Files over a configurable size are flagged, and may
be sent to Git LFS
IM-08Credentials come from environment variables or
workload identity, never from the command line or
the repo
IM-09A --delta mode applies only changes since the
last import commit, for the parallel run and cutover
IDAreaRequirement
NF-01SecurityGitHub App with least-privilege repository
permissions (contents read/write, pull requests,
metadata). Private key in Azure Key Vault,
accessed by managed identity
NF-02SecurityRendered HTML passes an allowlist sanitiser.
Scripts, event handlers and javascript: URLs are
removed. A test suite of XSS payloads must pass
NF-03SecurityAll paths are normalised and confined to the wiki
root. .., absolute paths and .git are rejected in
core
NF-04SecurityNo secrets in the repo, logs or client bundle.
Session cookies are HttpOnly, Secure, SameSite.
State-changing routes have CSRF protection
The file and function size limits in NF-13 are there for the local model as much as for
people: smaller units fit its context and produce fewer errors.
