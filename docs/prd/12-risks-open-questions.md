# PRD - Section 12

12. Risks and open questions
Open questions
Is the TypeScript and Next.js stack acceptable, or do you prefer .NET or Python? This
changes M0 and the tooling, not the milestone order.
One repo per wiki, or one repo with a folder per wiki? The plan assumes one repo per
wiki.
How many wikis, projects and pages are in scope for the pilot?
Is preserving full ADO history required, or is a clean start acceptable?
Do any teams rely on page comments or visit stats?
RiskImpactMitigation
Filename encoding rules differ
from what is documented
Pages vanish or collide
after import
M1 verifies against a real
exported wiki before anything
depends on it
Local model produces plausible
but wrong GitHub API code
Writes fail or corrupt
history
Contract tests in M4 and
recorded responses in M10.
Optional live test against a
scratch repo
GitHub API rate limitsSlow pages or failed
saves
SHA-keyed caching, webhook
invalidation, tree reads instead
of per-file reads
Secrets in old wiki history
spread to a new host
Credential exposureIM-04 blocks the push on
findings. Rotate any found
secret regardless
Markdown features render
differently from ADO
Trust loss during
evaluation
Fixture pages for every feature.
Pilot owners review the import
report
Agent edits damage pagesBad content, lost
structure
PR mode by default, --if-sha,
front matter and attachment
preservation rules
Scope creep into comments
and mentions
Delays the first
release
Keep P2 items out of the
milestone list until M23 is done
Which local model and context size will run the agent? A window under about 32,000
tokens may need milestones M2, M6, M10, M12 and M19 split further.
Does your GitHub plan (organisation, Enterprise Cloud) change the API rate limits we
should design for?
