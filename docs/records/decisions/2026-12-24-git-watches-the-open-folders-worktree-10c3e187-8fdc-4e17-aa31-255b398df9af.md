---
id: 10c3e187-8fdc-4e17-aa31-255b398df9af
date: 2026-12-24
---
## 2026-12-24 — Git takes macOS's file-change notices for the open folder's worktree, while it is in front

**Why**: the Git screen ran `git status` and the reads around it every ten seconds while it was in front, though nothing had changed. A read is the expensive part: one `git status` of 14,168 files takes 0.14 to 0.23 s of CPU, and a question answered from stats takes none worth measuring.
**Prior**: widens the When of 1c163935 (Work status counts file changes), which named Work status alone. Its platforms, its list of skipped folders, its one `git check-ignore` per worktree in 10 s, its switch and what never leaves Rust all stand.
**Decision**: while Git is in front and the File changes switch is on, the same watcher sees the open folder's worktree and no other. Git learns when that worktree last changed and since when it is watched; it gets no count and no name. The counts Monitor holds for the other worktrees wait. With nothing told, Git reads once a minute, because macOS can drop a notice and flag nothing. Where nobody watches, or the watcher reported an error, it keeps ten seconds; so it does for ten minutes after a read found a changed file no notice told of.
**Dissent**: an edit whose notice is lost, or that writes metadata alone, shows up to a minute late where it showed within ten seconds. On a Mac whose notice service ran at a full core, 24 of 30 changes were never told, to Atlas or to a second listener. The hour in Monitor has a gap while Git is in front, as it has while Monitor is hidden.
**Falsifier**: a watcher alive while neither screen is shown or with the switch off; a file name or a count in Git's answer; a commit made from rows a minute old because a notice was lost.
**Owner**: the lead of the architecture refactor, in the brief for the first slice of S06; the repository owner has not seen it yet.
