---
id: 51fb331c-091a-47d1-8d36-6d33af879a37
date: 2026-12-30
---
## 2026-12-30 — One press takes every worktree nothing is lost with, wherever it lies

**Why**: On 2026-12-30 the owner deleted four worktrees of another app by hand; the clean-up view would have removed none. All lay outside the repository folder, one with merged work, three on the base's own line with nothing done. The spec of 2026-12-20 names this act as the time to take them.
**Prior**: Amends `1607f967`: its "folder outside the repository", "never-moved branch" where a worktree is on it, and "ignored path the main checkout lacks" where a build makes that path again. Its other refusals and `61d34f31` stand.
**Decision**: One press also removes (1) a merged worktree wherever it lies; (2) one whose ignored folders the main checkout lacks, where they are `node_modules`, Cargo's `target` or a marked cache; (3) one without work, with its branch, once nothing wrote to its head, index, top folder or build output for 24 hours. All pass every other check of a merged one. A task Atlas lists stays, since its line leaves the list with the folder; where that list cannot be read, every worktree stays. Put back makes all again. Work's button shows the plan once more before the wider rule.
**Dissent**: A worktree made two days ago for work about to begin goes, and Put back lasts only until the next removal or Atlas ends. The app that made it may still list it. An edit deeper than one level in an ignored folder is not seen as a use.
**Falsifier**: a removed file that a person made; a task that left the list through this press; Put back of a worktree without work twice in a month; the owner still deleting worktrees by hand.
**Owner**: stark (left the rule to the session, 2026-12-30)
