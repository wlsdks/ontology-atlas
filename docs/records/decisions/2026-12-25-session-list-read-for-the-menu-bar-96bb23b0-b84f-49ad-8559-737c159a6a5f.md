---
id: 96bb23b0-b84f-49ad-8559-737c159a6a5f
date: 2026-12-25
---
## 2026-12-25 — The session list is read for the menu bar with no screen open

**Why**: the menu bar item must say who waits while nobody looks, and today `claude agents --json` runs only while Work status, Needs you or Git is visible. An agent that asks while the person is on the map, or in another app, is told of nowhere.
**Prior**: widens *When* of `236a2b21` and `a4745bcf`, and nothing else of them: the same program, arguments, sandbox and switch. Carries out `a8600513`. Keeps `3c8614d6` (names only for a screen that shows them): the menu bar gets no name.
**Decision**: while the item is shown and the session-list switch is on, Atlas watches the names of the files in `sessions/` of each Claude Code settings folder and reads the list 1 s after one changed, at most every 10 s, and every 5 minutes otherwise, or every minute while a list cannot be read or changes come with no file telling of them. It keeps, in memory, each session's process, project folder and state, and only of folders the person chose or Atlas made for them. No file there is opened, and no program runs where no session left a file. The switch off stops it and shows none of it at once, and the last reading leaves memory within a minute, and the page tells Rust the choice at every start, so nothing runs before it is known.
**Dissent**: a program of the person's now runs without a screen that shows its result, up to six times a minute, for as long as Atlas is open. Someone who never looks at the menu bar pays for it.
**Falsifier**: more than 0.5% of a core over 15 minutes with three sessions at work; a wait that shows later than 12 s; a session of a folder the person never chose in the menu; or a list read with the switch off.
**Owner**: the repository owner's decision `a8600513`, 2026-12-25; its bounds set by the session that built it
