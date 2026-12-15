---
id: d0d0a522-bd49-4702-809f-b24ccfb407e1
date: 2026-12-15
---
## 2026-12-15 — Harness reads one file in a repository's Git folder: the push-times record its own pre-push writes

**Why**: The pre-push hook timed every lane and printed the times into an agent's transcript, where nobody read them; 367 s of push once went unseen. The only stored lane times were a hand-written table in `docs/DEVELOPMENT-CHECKS.md` that goes stale. With agents pushing from parallel worktrees, a time without its branch answers nobody's question.
**Prior**: Extends the second exception (`e35a25fe`), which denies every `.git` path to the harness text reads; finds the folder the way the sixteenth's resolver does (`0dd7655c`), whose rules stand.
**Decision**: Harness › Checks reads `atlas-push-times.tsv` (format 1, `docs/specs/2026-12-15-checks-push-lane-times.md`) from the bound repository's common Git folder, found as the sixteenth finds it: a `.git` folder, a `.git` file whose `gitdir:` admin folder sits inside its `commondir`'s `worktrees/` and names the root back, or, with no `commondir`, the folder its `gitdir:` names unless that is another checkout's `.git` (a submodule's). The file is opened by its fixed name, regular, with a single name (no hard link), without following a link, and at most its last 256 KiB are read, whole lines only, as UTF-8 text. It returns that text, the file's path, and the branch names the record holds. Nothing else in a Git folder is opened or listed, nothing is written, no process is started; the gate is `only_the_push_times_file_is_read_in_the_git_folder`.
**Dissent**: A Git-ignored file in the checkout was simpler and visible to the person, but it splits the record across six checkouts, Atlas reads only the bound one, and every repository would need an ignore line; the planner and the lead chose the common folder.
**Falsifier**: In a fresh repository with a plain `pre-push`, an agent given only the drafted Ask cannot add a writer within 15 minutes, or after one push Atlas does not show Push times (the spec's criterion 8).
**Owner**: Ontology Atlas owner
