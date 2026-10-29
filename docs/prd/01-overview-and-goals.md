# PRD - Section 1

1. Overview and goals
Wikihub (working name) is a self-hosted replica of Azure DevOps Wiki: Markdown pages
stored in a GitHub repo, read and edited through a web app on Azure, and operable by AI
agents through three skills (read, create, update).
The core idea is that an ADO provisioned wiki is just a Git repo of Markdown with .order
files and an .attachments/ folder. Wikihub keeps that exact layout, so content moves in
and out of ADO with almost no conversion, and every edit is a Git commit with free
history.
Goals
1. Use the same content model as an ADO provisioned wiki.
2. Let people read and edit in the browser, where every save is a commit.
3. Let agents read, create and update pages through skills that share one rule set with
the web app.
4. Run on Azure with the repo on GitHub and infrastructure defined as code.
Success criteria (proposed targets, adjust freely)
CriterionTarget
Import fidelityPilot wiki imports with every unsupported-syntax
or broken-link case listed in a report, none silent
Round tripOpen a page and save it unchanged: zero diff in Git
Read speedp95 under 1 s for a cached page, under 2.5 s cold
Save speedSave to visible on screen in under 3 s
Agent traceabilityEvery skill write lands as a commit or PR with an
agent marker in the message
Link integrityRename or move a page and no inbound link in the
wiki breaks
