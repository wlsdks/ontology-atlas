---
id: 3c3c2560-6f28-4b8c-9508-da03b7219949
date: 2026-12-20
---
## 2026-12-20 — Workshop is renamed Agents and Your turn reads Needs input

**Why**: In the second naming round (R2) Workshop and Your turn were the two tiles a developer misread; Claude Code's own agent view groups sessions under a "Needs input" state, and developers call the screen of running sessions Agents (`docs/experiments/2026-12-20-rail-words-round-2-and-tree-tests.md`, after `docs/experiments/2026-12-20-user-facing-term-audit.md`).
**Prior**: Keeps `5439c250`: the For you destination, its full-window decision screen and its tile stay. Narrows `25afd00f` and `aa85e40e` to the labels: the codebase rail is Map, Harness, Domains, Wiki, then Needs input, Agents, Review, Git.
**Decision**: The Workshop tile and page (`/work-status`, `g w`) read Agents. The page shows the worktrees an agent runs in now; worktrees with no running agent fold into one line, "Worktrees without an agent (N)", that opens them in place, because Review and Git do not show a non-main worktree's work. The Your turn tile and page title (`/for-you`, `g y`) read Needs input; its screen is unchanged and its tile keeps the waiting count. Screen copy that named Workshop names Agents. No route moves.
**Dissent**: Needs input and the Agents page both show agent sessions, and the round read the two as one list (18/18); merging them is left for the next pass, with the 3-developer check.
**Falsifier**: In the owner's seven-day dogfood a developer looks for a waiting agent on Agents before Needs input, or opens Needs input to find which worktree an agent runs in.
**Owner**: Ontology Atlas owner
