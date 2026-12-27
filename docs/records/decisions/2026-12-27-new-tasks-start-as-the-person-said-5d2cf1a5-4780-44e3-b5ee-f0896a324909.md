---
id: 5d2cf1a5-4780-44e3-b5ee-f0896a324909
date: 2026-12-27
---
## 2026-12-27 — New tasks start where and as the person said once, for each project

**Why**: a person who wants another starting point, branch prefix or folder corrected each new task by hand, and Atlas forgot it.
**Prior**: widens *Where* of `hosted-agent-terminal` (`1468b60b`), which fixed the folder beside the repository and the branch Monitor compares with. Its other rows stand.
**Decision**: (1) `project-settings.json` in the app's data (0600), owned by Rust and read at every use, holds three values for each repository, known by the real path of what its worktrees share. (2) A folder enters only through the system's own panel, opened by Rust; the page gets an id that counts for that project until Atlas closes. (3) At every Start a kept folder must be there, writable, reached through no link, in no Git folder and in no repository that does not ignore it; else nothing starts. Atlas never makes it, since its disk may only be away. (4) A kept branch that is gone gives way to the automatic one, and the answer names it. (5) A prefix stands before a name Atlas makes, never before a typed one. (6) A damaged file counts as empty and stays as it is until a person puts a setting back; one of a newer Atlas is never written.
**Dissent**: a kept folder is a standing consent to write outside the place everybody knew, and between the last look at it and Git's own work a program of the same person could still swap it.
**Falsifier**: a task of one project starts with a value of another; a folder is made through a link or in a repository that does not ignore it; or a damaged file changes without a press.
**Owner**: the lead, for the settings the owner approved on 2026-12-27
