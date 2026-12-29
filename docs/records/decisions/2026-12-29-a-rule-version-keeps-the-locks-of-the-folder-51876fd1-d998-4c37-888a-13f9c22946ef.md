---
id: 51876fd1-d998-4c37-888a-13f9c22946ef
date: 2026-12-29
---
## 2026-12-29 — A rule version keeps the locks of the folder it is used in

**Why**: a review tried the built slice against the installed Claude Code. It read, in the copy, a file that the person's settings deny; what an agent wrote in the copy was deleted with it; 2.1.238 read both sets of rules.
**Prior**: amends (1) and (2) of `0024616b`; the rest of it, `eac1fff5` and `aa764ca0` stand.
**Decision**: (1) A file that `permissions.deny` keeps from being read, in the managed, local, project or person's settings, goes into no version, and is left out again when one is laid. Atlas reads those settings for it, only their `permissions.deny`; where one cannot be read, nothing is saved or started. (2) The run's settings file also denies `Edit` of the copy, and nothing else. (3) A copy that somebody wrote in is not removed: the task says so and starts nothing until it is gone. (4) A version needs Claude Code 2.1.239 or later; the start line asks `claude --version`.
**Dissent**: Atlas now follows Claude Code's pattern rules in its own code, which can drift from it; the table in `read_locks/tests.rs` holds what 2.1.358 did. A script can still write in the copy, and rules that a device manager or a server hands to Claude Code are not seen.
**Falsifier**: a session that read, through a version, a file its settings deny; text of an agent lost with a copy; a start on both sets of rules.
**Owner**: the repository owner, 2026-12-29, who asked for each fault the review finds to be fixed before the merge
