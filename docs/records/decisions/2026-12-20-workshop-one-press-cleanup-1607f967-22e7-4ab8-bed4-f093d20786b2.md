---
id: 1607f967-22e7-4ab8-bed4-f093d20786b2
date: 2026-12-20
---
## 2026-12-20 — One press in Workshop removes the worktrees and local branches origin's base already holds

**Why**: The owner, 2026-12-20: Atlas should judge and remove merged branches and worktrees in one click, without an agent. Removing a worktree with a 5.1 GB build folder took 1.6 s.
**Prior**: Widens `ed30a160` to local branches and drops its ignored-file confirm for a safe set; ends `80f8a6cb`'s deferral. Spec: `docs/specs/2026-12-20-workshop-one-press-cleanup.md`.
**Decision**: On a press, Rust runs `git fetch --prune origin` (row `git-remote`), then one item at a time logs branch, sha and result (no path), re-checks, and removes a worktree without `--force` or deletes a branch at its checked sha, when `origin/<base>` holds it by Workshop's merged rule. Never: the main checkout, the base branch, a never-moved branch, changes, a live lock, any own process working inside (idle shells too), a folder outside the repository, a branch behind `origin/<branch>`, a `.git` entry, a secret name, an ignored path the main checkout lacks, a branch on origin, Windows. Put back restores branches and folders until Close. Only a Mac's first press shows the plan first.
**Dissent**: Put back does not restore ignored build folders; a process can start between re-check and removal.
**Falsifier**: a deleted head `origin/<base>` lacked; an act without a press; a removal while a program worked inside; a removed file a person made.
**Owner**: stark (request, 2026-12-20)
