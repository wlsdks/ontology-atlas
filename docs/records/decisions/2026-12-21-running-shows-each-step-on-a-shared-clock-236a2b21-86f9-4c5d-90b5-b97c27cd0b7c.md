---
id: 236a2b21-86f9-4c5d-90b5-b97c27cd0b7c
date: 2026-12-21
---
## 2026-12-21 — Running shows each agent's step on a shared 15-minute clock, with a This computer panel

**Why**: On 2026-12-21 the owner asked to see and manage every agent, worktree, CPU, memory and port from Running. Facts must not be abstracted away, and the person must perceive that work is going on. The research found that waiting, quiet and the exact step are the best-supported needs. Here 89 % of steps are shell commands. The owner accepted picture F, in which each agent's own line carries a silhouette of how many hands worked at once.
**Prior**: Builds on `80f8a6cb`'s live line. Amends its hour axis to 15 minutes shared by every row, and its three spaces to a list and a panel. Keeps its quiet limit, its ports read and its two acts, `ed30a160`'s rules, `1607f967`, and `5b83163d`'s name.
**Decision**: The list groups agents by what they need from the person. Each step is shown as written, after its lead-in, with secret-named values hidden. A sign of work comes only from a step's record, the CPU of its programs or a file change, never from the agent program's own CPU. Up to five subagents get a line each, then one folded line. Row heights are fixed: a new command replaces a line. The panel's list holds every worktree. The activity read also returns names of files changed beyond the base, commits behind, and commits not on any remote. Nothing is written or sent, and nothing is read or moved while the page is hidden. The spec is `docs/specs/2026-12-21-running-tab.md`.
**Dissent**: The research finds no wish for a constant CPU figure, a worktree list or the concept. The owner may want every subagent in the list, or the hour back.
**Falsifier**: The spec's acceptance checks fail. Or a hung agent shows a mark of work. Or a planted marker of criterion 7 reaches a payload.
**Owner**: Ontology Atlas owner
