---
id: 22feecfa-bb16-49f4-adfc-b4610c71d9ad
date: 2026-12-24
---
## 2026-12-24 — A change with no way back passes the act door; every other change of a repository holds a turn

**Why**: The architecture package asked that every act pass the door, so every changing command would become an act. Read one by one, 134 of 312 commands change something, and beside Cleanup's four only three destroy or end what no press in Atlas brings back. The rest would have cost about 125 commands at about 200 lines each (an estimate) for a line in a log. For a person, keeping the text a change replaces is worth more than that line.
**Prior**: overturns invariant I2 of `docs/architecture/README.md` as it was worded ("Every act passes the door. No code changes a file, a process, an agent's input or a consent except inside an act the door runs"), slice S13 of `docs/architecture/migration.md` whole, and the acts for push, pull and restore in S36 and S37. One dispatcher and one door (D1), one act log (D6) and the owner's unrecorded stop (D7) of `docs/architecture/decisions.md` stand.
**Decision**: A change passes the door when it destroys the only copy of something, or ends a program Atlas did not start, and no press in Atlas brings it back. Every other change of a repository holds a turn: one table for the app, first come first served, 30 seconds at most. Every change of a person's file states what it replaces and is refused when that changed. The two acts still to come are a dev server's stop and the deletion of a fix's worktree.
**Dissent**: with every change behind one door the act log would answer what Atlas did, and one place would hold every check. The log will not name a pull, a push or a commit; Git's own history does.
**Falsifier**: a second caller, a bot or a run, may push, pull or restore: it needs an offer on a card, and that act is written with that caller. Or a change outside the door is found that no press brings back.
**Owner**: Architecture.
