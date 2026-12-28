---
id: 4c537888-dc53-4753-b7e6-ebeb38c5135e
date: 2026-12-28
---
## 2026-12-28 — Agents write tickets into the repository's Git folder, and no ticket asks first

**Why**: the owner: agents write a ticket before any work, set its scope and record as they build.
**Prior**: overturns `cab0d7e4` (task-status store retired: agents typed states that went stale). Here nobody types one; it is worked out from Git, so a folder without Git has no tickets. Settles with `37f63e81`: a task's numbered points are its ticket's `done_when`, one store for Moru and Tickets; merged never reads as done. Narrows `AGENTS.md`: under Ask before every write each write waits.
**Decision**: `docs/specs/2026-12-28-tickets-agents-write.md`. One Markdown file each, `ontology-atlas-ticket/v1`, in `ontology-atlas/tickets/` of the Git folder all worktrees share: each worktree, the app and any server reach it there, and not in the app's data. `start_ticket` and `update_ticket` write it and never ask: they change no file of the project, map or index, like the to-do lists already let go, and a question before each note costs the presses a ticket is to save. So no card, receipt or undo. Read-only mode hides both, and a turn that only reads is refused them. A ticket that cannot be written says so and stops no work.
**Dissent**: the planner advised against it: in a trial on past work the open lines would have helped 0 of 20 later tasks, where 7 were the mark. Tickets get written to please the rule. An exception, however small, weakens a promise people rely on, and a line can carry words meant to steer the next agent; it is only quoted as data. A clone does not carry tickets.
**Falsifier**: in ten working days the owner opens Tickets unasked on fewer than five; a third of the first 50 were never closed or name everything as their scope; or one was written that a person wanted to be asked about.
**Owner**: Stark
