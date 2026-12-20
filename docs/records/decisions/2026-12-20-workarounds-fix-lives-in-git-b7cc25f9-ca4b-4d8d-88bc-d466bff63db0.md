---
id: b7cc25f9-ca4b-4d8d-88bc-d466bff63db0
date: 2026-12-20
---
## 2026-12-20 — A workarounds fix lives in Git and the app's data folder

**Why**: the workarounds lens fixes one place per press in a worktree of its
own, so the checkout stays as it was and a wrong fix is one discard away; that
worktree, its branch and what it fixes need a home in the person's repository.
**Prior**: builds on ba95a928 (cardless edits and commands inside the fix
worktree) and f55ccb98 (`run_in_fix_worktree`); adds a store to
`.claude/rules/local-first.md` promise 3; Atlas made no branch before.
**Decision**: a fix is a worktree at
`<app data>/fix-worktrees/<repo-name>-<hash8>/<branch-leaf>` on a new branch
`atlas/fix-<shape>-<place-slug>` from the checked-out commit, with
`branch.<branch>.atlas-fix-{place,shape,base}` in `.git/config`; beside it a
detached check worktree `<branch-leaf>-base` and `.atlas-tmp-<branch-leaf>/`,
the fix's own object store. Git is the only fix list; verdicts live in memory.
Discard, or Remove once merged, deletes only an `atlas/fix-` branch carrying
those keys and the worktrees Git records where Atlas put them.
**Dissent**: a worktree beside the repository is easier to find in an editor,
but the person never granted that parent folder; a verdict file would survive
a restart, at the cost of a second store.
**Falsifier**: a fix start that changes the checkout's `git status`, a discard
that deletes another branch or a folder Atlas did not make, or a verdict on disk.
**Owner**: the repository owner, through the coordinator's brief, 2026-12-20.
