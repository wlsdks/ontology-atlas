---
id: a4745bcf-a794-432a-a92e-678c1d6499f7
date: 2026-12-21
---
## 2026-12-21 — Running reads subagents' steps every 5 seconds, in memory only

**Why**: On 2026-12-21 the owner answered yes to question 1 of `docs/specs/2026-12-21-running-tab.md`. Without these fields a subagent's line and the silhouette of work stay empty, and a subagent that waits or failed cannot lift its lead.
**Prior**: Widens `67a26c36`, which left out tool names, inputs, results and `description`. Widens the fifth exception's session-files row (`.claude/rules/surface-exceptions-workshop.md`), and `80f8a6cb`'s 10-second pace for the session files.
**Decision**: For a session and its subagents, Atlas reads each tool step's name, its command or target, its start and end time, and whether its result was marked an error. It keeps the last 8 steps, a question's text, a subagent's short task, a command's short description and the context size.
- The session files are read every 5 seconds, only while Running is visible.
- Nothing of a tool's result is kept except the error mark.
- Secret-named values are masked in Rust before anything reaches the page.
- All of it stays in memory, never on disk.
- One switch in Settings, on by default, stops the read.
- A hosted session's files are still never opened (`d3de3e43`).
**Dissent**: Commands and tasks become visible to anyone who looks at the screen.
**Falsifier**: Any one of these:
- a planted marker from a tool result, a message, a Write `content` or an `API_TOKEN=` value reaches a payload;
- a step is read while the switch is off or the page is hidden;
- the reads cost more than 1 % of one core over 10 minutes.
**Owner**: Ontology Atlas owner
