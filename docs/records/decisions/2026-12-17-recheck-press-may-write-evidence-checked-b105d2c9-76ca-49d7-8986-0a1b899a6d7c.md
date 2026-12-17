---
id: b105d2c9-76ca-49d7-8986-0a1b899a6d7c
date: 2026-12-17
---
## 2026-12-17 — A person's Still true on Recheck may write evidence_checked, committed as the scheduled recheck commits it

**Why**: Recheck rows (`docs/specs/2026-12-17-recheck-page.md`) could only send a person elsewhere; a row left only on a new commit of its document or a scheduled recheck's mark.
**Prior**: Narrows 9a543b1b (only Atlas, after a recheck's read-only agent turn, may write the mark). Its conditions stand: one `evidence_checked: <HEAD>` line, the document otherwise unchanged, HEAD unmoved, a commit of just those documents on the checked-out branch, never the remote's default branch, no push; `patch_concept` and `add_concepts` still refuse the key.
**Decision**: A press of Still true on one row, or All N still true on a Tidy-ups group, writes that line through the recheck's writer (`markEvidenceChecked`, `git_recheck_commit`); Undo uses `git_recheck_undo`. It commits rather than leaving the change for Git: the walk dates a document by committed bytes (`path_dating.rs`), so an uncommitted mark stays stale on every screen. A document with an uncommitted edit is left and named. Look at these first has no bulk press.
**Dissent**: A press is an unchecked claim; the Nov-27 sample found 5 of 20 partly outdated, and a bulk press can clear rows nobody read. An uncommitted mark could be reviewed in Git first.
**Falsifier**: A press commit holding anything but `evidence_checked` lines, or landing on the remote's default branch; or, within 30 days, a reread of 20 concepts settled here finds 2 or more outdated, 1 or more of them from All still true.
**Owner**: jinan
