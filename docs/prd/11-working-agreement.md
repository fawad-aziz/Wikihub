# PRD - Section 11

11. Working agreement for the local coding agent
A local model has a small context window and no memory between sessions, so the plan
assumes one milestone per session and a fresh context each time. Do not feed this whole
document in at once.
How to feed it
1. Export this doc to Markdown and split it into files under docs/prd/: one file per
numbered section, and one file per milestone (docs/prd/milestones/M07.md).
2. Commit an AGENTS.md at the repo root that holds the rules below and a one-paragraph
product summary.
3. For each session load only: AGENTS.md, the milestone file, the PRD sections its Load
line names, and the source files the agent opens itself.
4. After each milestone, update docs/progress.md with what was built, the public
function signatures, and anything the next milestone must know. The next session
reads that file instead of re-reading the code.
Rules for AGENTS.md
Work on one milestone at a time and do not start the next one.
Write the tests first, from the Done when list. Make them fail, then make them pass.
Touch only the packages the milestone names. If another package needs a change,
stop and write it in docs/progress.md under "Requests".
Keep files under 400 lines and functions under 60 lines. Split instead of growing.
No new dependency without a one-line reason in the commit message. Prefer the
standard library and the dependencies already listed.
core and markdown stay free of I/O. Network and disk access belong in storage only.
Never invent an ADO or GitHub API behaviour. If unsure, write a small test against the
fixture or a mocked response and state the assumption in docs/progress.md.
Finish with pnpm verify green and one commit titled M<number>: <name>.
If a milestone cannot be finished in one session, stop at a green state and report what
is left, rather than leaving broken code.
Kickoff prompt to paste for each session
You are implementing milestone M<N> of the Wikihub PRD.
Read, in this order: AGENTS.md, docs/progress.md, 
docs/prd/milestones/M<N>.md,
and the PRD sections named on its Load line.
Write the failing tests from the Done-when list first, then implement.
Touch only the packages named in the milestone.
When finished: run pnpm verify, update docs/progress.md, commit as "M<N>: 
<name>",
and reply with a 5-line summary and any open questions.
Definition of done for any milestone: all Done-when checks pass, pnpm verify is green,
docs/progress.md is updated, one commit exists, and nothing outside the named
packages changed.
