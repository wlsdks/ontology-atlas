---
id: 3c3c2560-6f28-4b8c-9508-da03b7219949
date: 2026-12-20
---
## 2026-12-20 — Agents gathers waiting and working sessions; For you and Workshop leave the codebase rail

**Why**: In the second naming round For you read as a feed (6/6) and its tile and Workshop's read as one list (18/18); in both tree tests the tasks of finding a waiting agent and a running worktree succeeded 12/12 under every restructure; Claude Code's own agent view groups sessions under a "Needs input" state.
**Prior**: Overturns `5439c250` (For you as a rail destination). Narrows `25afd00f` and `aa85e40e`: the codebase rail is Map, Harness, Domains, Wiki, then Agents, Review, Git, and Workshop's name gives way to Agents.
**Decision**: On a codebase folder `/work-status` is labelled Agents (tile and `g w`). It shows Needs input first, every row For you listed, then Working, the worktrees an agent runs in now with the computer's load. A session that ends leaves both. Worktrees with no running agent are no group: Review and Git do not show a non-main worktree's work, so they fold into one line, "Worktrees without an agent (N)", that unfolds them in place. The Needs input count is the Agents tile's badge. `/for-you` and `g y` stay and open `/work-status#needs-input`; an organization folder still opens Today. No route file is removed.
**Dissent**: Decisions that come from no agent (a concept kept for a person, a document's question, a Harness proposal) now sit under an agent tile.
**Falsifier**: In the owner's seven-day dogfood a waiting agent is answered later than with For you, or a decision that comes from no agent is not found within a minute.
**Owner**: Ontology Atlas owner
