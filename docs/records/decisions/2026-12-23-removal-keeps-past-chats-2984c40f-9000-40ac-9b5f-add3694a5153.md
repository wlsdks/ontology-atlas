---
id: 2984c40f-9000-40ac-9b5f-add3694a5153
date: 2026-12-23
---
## 2026-12-23 — Removing or reconnecting an agent keeps the person's past chats

**Why**: Remove what Atlas installed and Reconnect deleted the app's whole agent folder, and the agent keeps its conversations in that folder. A person who pressed either to repair a sign-in lost every past chat with it, and no words on the press said so. Reading the code on 2026-12-23 showed the same for Codex, whose Reconnect is the same function.
**Prior**: narrows "removable without trace" in 2026-08-20 (88). The app still removes every program it installed into its own folder, except a Node.js another agent runs on, and every sign-in it keeps; the connector stays in npm's cache. What the person and the agent wrote to each other is the person's and stays. The other three conditions of (88) and all of (89) stand.
**Decision**: Remove and Reconnect delete everything in the agent's app-owned folder except its conversations: `projects/` for Claude Code; `sessions/`, `archived_sessions/` and `session_index.jsonl` for Codex. The list names what is kept, so an account file a later version adds is deleted. The sign-in goes first, and when it may still be stored nothing else is deleted and the press fails. Claude Code's settings in that folder ask it to keep conversations for 3650 days in place of its default of 30, since a kept chat that vanishes a month later was not kept. The press says that past chats stay.
**Dissent**: conversations are plain text and stay on the disk after a press many people read as "remove everything", also after the app is deleted, and no control in Atlas deletes them. Whoever wants them gone has to delete the folder by hand.
**Falsifier**: people ask how to delete their chats after pressing Remove (then Atlas needs a second press that names them), a kept chat does not open again after Remove and a new setup, or a kept file turns out to hold a sign-in.
**Owner**: the lead of the session, on the product planner's proposal
