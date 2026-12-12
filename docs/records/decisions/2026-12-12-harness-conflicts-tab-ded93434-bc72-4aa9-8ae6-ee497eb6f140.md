---
id: ded93434-bc72-4aa9-8ae6-ee497eb6f140
date: 2026-12-12
---
## 2026-12-12 — Harness gains a Conflicts tab that names colliding worktrees before the merge

**Why**: the owner runs several agent sessions on one repository and learned that two of them had rewritten the same lines only when the second failed to merge; asked on 2026-12-12 for conflicts to be resolved fast and cleanly and for that to be a Harness feature, and delegated the open choices to the lead agent. Over 14 days of this repository 81 of 790 merges conflicted, and a syntax-aware tool settled 91 of the 282 files, so most need the judgement of the session that wrote the lines.
**Prior**: overturns the count in `5172ef7d` (Harness is four tabs); keeps its one page scroll, 8-line excerpts and Improve as arrival. Widens the third exception's process listing to one more screen. Leaves the thirteenth alone: nothing is typed into a hosted terminal.
**Decision**: Harness gains a last tab, Conflicts, drawn only with two or more worktrees. Atlas tries the merge of every two branches, and of each with the base branch, at most 200 a read, with objects in a temporary folder and no repository program run; it lists only merges that really stop, shows both sides and their commit subjects, and copies a note on a press. It writes to no worktree, branch or file, fetches nothing, stores nothing and picks no side. The read is the eighteenth written exception. Spec: `docs/specs/2026-12-12-harness-conflicts.md`.
**Dissent**: a collision is live work, not a setting of the harness, so it may belong in Workshop, where the worktrees are already listed; and someone who never opens the tab still learns at the merge. Reversal: the same view inside Checks, or names and line numbers only.
**Falsifier**: two weeks after shipping, over half of the conflicted merges were pairs Atlas could have listed and the owner had not opened; or more than 4 of the next 20 listed pairs needed no hand at the merge.
**Owner**: Stark (choice delegated to the lead agent, 2026-12-12)
