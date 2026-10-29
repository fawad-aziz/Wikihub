# PRD - Section 2

2. Scope, users and decisions made
Version 1 is a faithful wiki for reading, editing and agent access. The hard-to-replicate ADO
extras are deferred.
Users
Non-goals for v1
Page comments, page visit stats, and live @mention resolution
Real-time multi-user co-editing
Two-way sync with ADO (the importer is one-way, re-runnable)
Multi-tenant SaaS behaviour
Work item integration beyond rewriting #1234 to a link
Decisions already made
RoleCan do
ReaderBrowse, search, view history
ContributorEverything a reader can, plus create, edit, move,
delete and upload
AdminEverything a contributor can, plus manage roles
and wiki settings
Agent (skills)Read, create, update through the CLI, as a
contributor, PR mode by default
DecisionChoice
Product shapeDynamic web app that reads and writes the
GitHub repo (Option B)
Source of truthGitHub repo, one repo per wiki (to confirm)
LayoutADO provisioned wiki layout, unchanged
HostingAzure
MigrationClone ADO wiki repo, then lint, transform, push
