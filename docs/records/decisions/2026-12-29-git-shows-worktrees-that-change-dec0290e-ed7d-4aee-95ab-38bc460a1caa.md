---
id: dec0290e-ed7d-4aee-95ab-38bc460a1caa
date: 2026-12-29
---
## 2026-12-29 — Git shows in which worktrees of the repository files change now

**Why**: the owner, 2026-12-29 (translated): the worktrees being worked on right now should be marked somehow, or move. Git knew only of Claude Code sessions, by the folder each was started in. A session that edits another worktree, and every agent of another kind, left no mark on the branch it worked on.
**Prior**: widens `10c3e187`, by which the watcher sees the open folder's worktree and no other while Git is in front. All else of `10c3e187` and `1c163935` stands: macOS alone, the switch, the skipped folders, one `git check-ignore` per worktree in 10 s, nothing while hidden, no name or path out of Rust.
**Decision**: while Git is in front and the File changes switch is on, the one watcher sees every worktree Git lists for the open repository. Beside what it tells of the open folder's worktree, Git gets the ids of the worktrees where a counted change is less than two minutes old: no time, no count, no name. The branch open there wears a moving dot and the words "Files changing" in the sidebar and in History, and stands over the other rows, never as a card, which stays an agent's. An agent seen working or waiting there says so instead.
**Dissent**: a person's own save, or a build that writes a tracked file, looks the same as an agent's work, so the words speak of files and not of an agent. Two minutes of quiet thinking end the mark while the agent still works. A repository with forty worktrees has forty folders watched while Git is in front, where it had one.
**Falsifier**: a mark that moves while Git is behind another window or the switch is off; a file name, a count or a time of another worktree in Git's answer; or a branch the owner knows is being worked on that shows no mark in five minutes with files saved.
**Owner**: Stark
