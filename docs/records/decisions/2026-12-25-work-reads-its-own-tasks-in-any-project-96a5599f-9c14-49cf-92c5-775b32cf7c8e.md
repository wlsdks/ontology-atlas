---
id: 96a5599f-9c14-49cf-92c5-775b32cf7c8e
date: 2026-12-25
---
## 2026-12-25 — Work reads the session of a task it started in any project

**Why**: a task that asked while another project was chosen read "running", so nobody was told that it waited. Seen in the hidden app on 2026-12-25.
**Prior**: widens `929c2179` and `80f8a6cb`, which read sessions of the chosen repository's worktrees only. Stays inside `1468b60b`: the folder is one Atlas made on the person's Start, and its session is already read whenever its project is in front.
**Decision**: a page's ask also gets the sessions whose folder lies in the folder of a task Atlas started, while that task's terminal is open here. Rust takes the folders from its own list and the page sends no path. No new program, field or pace. They come apart from the repository's own, named by the task, and only Work draws them. Without a usable repository the ask names none and gets these alone, so no other project's agents, worktrees or map stand under the chosen folder's name.
**Dissent**: a stopped task is not read, so a Claude Code the person opened in its folder elsewhere shows only while its project is in front.
**Falsifier**: a session outside the chosen repository and outside such a folder reaches the page, also one beside the folder or in one whose path only begins like it; or a waiting task reads as running.
**Owner**: the lead, within what the owner approved on 2026-12-24
