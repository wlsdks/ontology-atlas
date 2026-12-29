---
id: 61d34f31-6419-4112-a3f1-94c86e2f0ad7
date: 2026-12-29
---
## 2026-12-29 — A press on a task's card clears its worktree away, holds what is uncommitted, and another brings it back

**Why**: owner, 2026-12-29: each worktree needs settings of its own, as a feature of Atlas and no copy of another app's menu, and what agents pile up must be easy to clear. Worktrees took at least 55 GB on his computer that day. He chose the card beside the row out of three drawn forms.
**Prior**: overturns, of `1468b60b`, that Work removes no folder on a press. For the folder of a task alone it goes past `1607f967`: that cleanup takes only merged worktrees, never one with changes and never one outside the repository. This one takes an unmerged one, with changes, beside the repository, since nothing of it is lost. Keeps its other refusals and that no worktree goes by `--force`.
**Decision**: (1) Only a task Atlas started, only on a press. (2) Uncommitted files become a commit under `refs/atlas/tidied/`, read back before the folder goes; the branch is never touched. (3) The folder stays where anything would be lost: a program at work, a lock, an unfinished act, a submodule, a secret name or an ignored file the main checkout lacks. (4) The kept line and the act log know the ref before anything leaves, so a crash or a restart can bring all back. (5) Files that others stand in the way of stay held, and nothing is written over.
**Dissent**: a hidden ref keeps objects alive that no Git screen shows. An older Atlas that runs beside this one can carry a stale mark until it reads the line anew. A clean worktree cleared away and taken off the list leaves its small ref. A program may start between the last look and the rename.
**Falsifier**: a file that was in the folder and is neither in it, in a commit nor held after a press; a folder that goes while a program works in it, or without a press; or in two weeks the owner clears a task's worktree away in a terminal.
**Owner**: stark (request, 2026-12-29)
