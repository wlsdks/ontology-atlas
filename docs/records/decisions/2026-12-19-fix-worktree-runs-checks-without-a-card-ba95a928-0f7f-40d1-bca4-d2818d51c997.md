---
id: ba95a928-0f7f-40d1-bca4-d2818d51c997
date: 2026-12-19
---
## 2026-12-19 — The workarounds fix agent runs checks in its own worktree without a card

**Why**: the workarounds lens (`docs/specs/2026-12-19-weeds-lens.md`) promises
one press per fix; a fix runs tests and lint several times, and a card per
command breaks that promise. The owner answered the spec's question with yes.
**Prior**: narrows, for this one worktree only, the rule that agent commands
wait on a card (`docs/features/map/agent-panel.md`); in-folder Markdown that
applies while undo is ready (the vault write rule) is the model.
**Decision**: in the worktree Atlas creates on a new branch for one fix, file
edits and commands apply without a card while their working folder stays
inside it; such a command runs sandboxed with the network denied and writes
confined to the worktree. A command needing more, push, merge, and any change
in the checked-out folder still ask. Deleting the worktree undoes everything.
**Dissent**: a sandbox can be wrong about what a test touches; a card per
command would let a person see each one first.
**Falsifier**: a cardless command whose working folder is outside the fix
worktree, a cardless push or merge, or a changed file in the checked-out
folder after a fix run.
**Owner**: the repository owner, 2026-12-19 ("of course, go with yes").
