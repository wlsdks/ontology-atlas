---
id: 80f8a6cb-044e-4849-a0f5-fb7972d69ea1
date: 2026-12-09
---
## 2026-12-09 — Workshop becomes a control tower: the computer and each agent on one hour axis, and two one-press acts

**Why**: Owner, 2026-12-09: Workshop as the control tower, with the computer's load, work seen happening, spaces to enter, every function measurable. Today it says "Memory is running low" with no amount and keeps one load sample.
**Prior**: Spec `docs/specs/2026-12-09-workshop-tower.md` supersedes the 2026-11-27 tower spec and the 2026-11-25 By session spec, and amends the controls spec. Beyond `ed30a160`: one more target, a dev server; background priority and worktree removal unbuilt. Beyond `43842310`, `635500f0`: an hour of returned figures in page memory. Beyond `01b5d13d`: ports under any listed session. Beyond `929c2179`, `67a26c36`: a session's model, tool-use times and newest tool name and first argument; a subagent's tool-use times; never `description`. Keeps `96633169`'s order.
**Decision**: Computer as row 0, one row per agent session, subagents under it; Agent, This computer and Worktrees spaces. Every figure has its capacity, limit or unit. Wait amber at once, red at 30 min; quiet subagent amber at 10 min. Reads only while visible; the hour shows a gap. The live line is one plain line, never logged, stored or sent, behind its own switch (on). Acts, after a question in place stating the GB, `SIGTERM` only, logged first: stop leftover processes; stop one dev server under a listed session, never the agent program. Atlas never ends a session.
**Dissent**: The live line shows commands on a shared screen; it is the owner's own machine, and a switch hides it. Tool-use records are undocumented; lanes fall back to file changes. No pidfd on macOS.
**Falsifier**: Live-line text in a file, log, error, URL or send; a read or timer while hidden; a signal to an agent program, outside listed sessions, or unasked; after Round 3 the owner still opening Activity Monitor or `ps` to see the load.
**Owner**: Lead, under the owner's delegation of 2026-12-09, translated: "carry it through as you judge best, Workshop included, and improve the design"
