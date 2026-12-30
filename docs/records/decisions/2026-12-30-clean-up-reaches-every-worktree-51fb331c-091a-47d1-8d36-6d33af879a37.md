---
id: 51fb331c-091a-47d1-8d36-6d33af879a37
date: 2026-12-30
---
## 2026-12-30 — One press takes every worktree nothing is lost with, wherever it lies

**Why**: On 2026-12-30 the owner deleted four worktrees of another app by hand; the clean-up view would have removed none. All lay outside the repository folder, one merged, three on the base's own line. The spec of 2026-12-20 names this act as the time to take them.
**Prior**: Amends `1607f967`: "folder outside the repository", "never-moved branch" where a worktree is on it, "ignored path the main checkout lacks" where a build made it. Its other refusals and `61d34f31` stand.
**Decision**: One press also removes (1) a merged worktree wherever it lies; (2) one whose ignored folders the main checkout lacks, where the tool's own mark proves a build or package manager made them; (3) one on the base's line, with its branch, once nothing wrote to its head, index, top folder or build output for 24 hours, and no commit stands in its logs alone. An ignored file no build makes, and which the main checkout has otherwise or not, goes into Git under `refs/atlas/tidied/cleanup/` first, for 30 days; Put back returns it. What cannot be held keeps its worktree. A task Atlas lists stays, also where Git moved it; while one line of that list cannot be read, every worktree stays.
**Dissent**: A worktree made two days ago for work about to begin goes; Put back lasts only until the next removal or Atlas ends. A task of another Atlas on this Mac, with its own data folder, is not known. A folder goes with what is in it, unheld, where a person tagged it as a cache or it has a tool's own name (`.next`, `.gradle`, `__pycache__` and such). A commit undone or amended on a merged branch goes with its log.
**Falsifier**: a removed file that a person made; a task that left the list through this press; Put back of one without work twice in a month; the owner still deleting worktrees by hand.
**Owner**: stark (left the rule to the session)
