---
id: 20c8dc2e-dbcc-4e31-8647-4c988ce6d3b2
date: 2026-12-30
---
## 2026-12-30 — Work reads the session in a terminal of any project's own folder

**Why**: Atlas opens terminals in the own folder of each open project, and an agent in one of them had no row while another project was in front, so nobody was told that it waited.
**Prior**: widens `96a5599f`, which lets in the sessions of tasks Atlas started. Stays inside `929c2179`: no new program, field, pace or switch.
**Decision**: a page's ask also gets the Claude Code sessions that run in a terminal Atlas opened in a project's own folder. They are told by the number of their program, which Rust takes from its own terminals, never by the folder, where another app's session may stand too. They come apart from the repository's own, named by the terminal, and only Work draws them, under their own project. Such a session's files are read by its own folder.
**Dissent**: another agent program there, such as Codex, still shows only while its project is in front, since it is known by the worktrees read then. An agent of another app in that folder shows only then too.
**Falsifier**: a session of another app outside the repository in front reaches the page; or an agent that waits in such a terminal has no row under its project.
**Owner**: the lead, within the list the owner asked for on 2026-12-30
