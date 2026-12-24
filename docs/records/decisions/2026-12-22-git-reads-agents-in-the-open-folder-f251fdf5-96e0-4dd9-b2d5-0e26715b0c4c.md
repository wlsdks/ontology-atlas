---
id: f251fdf5-96e0-4dd9-b2d5-0e26715b0c4c
date: 2026-12-22
---
## 2026-12-22 — Git reads which Claude Code sessions are in the open folder, while it is visible

**Why**: every reader of the drawn commit form (`docs/specs/2026-12-22-git-one-screen-two-jobs.md`)
asked whether an agent was still at work in the folder. Every file starts ticked, so an agent's
half-finished file is the likeliest wrong commit.
**Prior**: widens the When of 37ad7ca2 (Needs you, then For you, reads the list), whose falsifier
names a read while neither of its two screens is visible. Its program, sandbox, denied network,
fields, limits, switch and shared pace stand, and a Claude Code process must be seen (929c2179).
**Decision**: the same read may also run while Git is visible; one read serves Monitor, Needs you
and Git. It opens the sessions' own files as before. Only each session's state and the worktree of
its folder reach the Git page; Rust cuts the rest, the name included. Git's ask never says `steps`
and by itself keeps no name. The page says an agent Atlas can see works, waits or is open here and
that others may be; never that nobody is, nor who made a change. Nothing new is stored or sent.
**Dissent**: a third screen makes the read run more often. A session is known by the folder it
started in, so one that moved here is not seen and one that left still is.
**Falsifier**: a read while none of the three is visible or with the switch off; a field beyond
state and worktree in Git's payload; an agent's unfinished work committed because nothing was shown.
**Owner**: the repository owner, 2026-12-22, relayed by the lead, after being told that it is the
list Monitor and Needs you read and that nothing new is collected or sent ("I think we can do both 1 and 2", translated).
