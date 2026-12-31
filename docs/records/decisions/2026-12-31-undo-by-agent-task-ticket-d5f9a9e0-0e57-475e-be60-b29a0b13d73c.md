---
id: d5f9a9e0-0e57-475e-be60-b29a0b13d73c
date: 2026-12-31
---
## 2026-12-31 — What an agent changed is kept for 14 days, and taken back by a merge

**Why**: The owner asked for changes to be undone by agent, task and ticket, "close to perfectly". Git knows no agent, and a tool's own undo misses what a shell command wrote. In a trial with real Git and scripts for agents, 268 random rounds took back 606 of 685 files, left 79 and named them, and lost no line of anybody else.
**Prior**: Widens the agent undo store of `local-first.md` from the documents of a chat to the files an agent of a task changes. Leaves "the act log holds no text" as it is: these copies lie in a store of their own.
**Decision**: Atlas looks at a task's worktree right before and right after each call that may write, keeps each changed file as it was and as it became for 14 days, and lists them on the Git screen by ticket, task and agent. Taking back is a three-way merge of each file, shown first and made with one press; a file whose same lines changed again is left whole and named, and so is every file of which nobody can say that the agent wrote it. Secret-named files are read, and sums of their lines held in memory alone, so that their text is not copied under another name. Nothing is committed and no history is rewritten. The hook never says no to a call, and a call goes on where Atlas does not answer. Rejected: a commit per request, as it fills the history; `git revert`, which knows commits and not agents; asking the agent to undo, which cannot be checked.
**Dissent**: Copies of a person's code lie a second time on their disk; each writing call waits some 0.15 s twice; and what the person saves while a command of the agent runs counts as the agent's, which the page says and *Bring back* mends.
**Falsifier**: A line nobody picked is lost; a file with a secret name is found among the copies; an agent of a task stops or slows so that somebody notices; or a request's changes are missing though Atlas ran.
**Owner**: Ontology Atlas owner for the feature; the way it merges, the 14 days and the 1 GiB are the lead's
