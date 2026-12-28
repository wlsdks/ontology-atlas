---
id: 3e4a54e0-9b97-48a4-9890-b6948ccc1f5e
date: 2026-12-28
---
## 2026-12-28 — Tickets is a rail destination at `/tickets`, after Work

**Why**: The owner asked on 2026-12-28 for a screen of its own where agents write what they set out to do and record it as they build. No screen answered what an agent meant to change, or what it left: that stood in pull requests, terminals and conversations.
**Prior**: The spec `docs/specs/2026-12-28-tickets-agents-write.md` reopens `cab0d7e4`, which retired a store of task states that agents typed; here nobody types a state. `5b83163d` keeps Work and Agents as they are, and `0bbc8208` the rest of the rail.
**Decision**: Add the route `/$locale/tickets/` as an app screen (the website shows the app-only page), on a codebase folder's rail in the group of one piece of work, after Work and before Review, key `g k`. The address names the opened ticket (`ticket=`) or the page in its place (`view=`). No chat panel opens beside it: the paper of two halves needs the width, and a page under 1208 px shows the list or the ticket, not both.
**Dissent**: The lead and the planner wanted a trial of three days with plain files before a screen: a trial on past work found no case where an earlier agent's open lines would have changed a later one's work. A tenth tile also makes the rail harder to scan.
**Falsifier**: In the owner's first week after the release they open Tickets on fewer than three days, or look for what an agent left in its pull request while its ticket has it.
**Owner**: Ontology Atlas owner
