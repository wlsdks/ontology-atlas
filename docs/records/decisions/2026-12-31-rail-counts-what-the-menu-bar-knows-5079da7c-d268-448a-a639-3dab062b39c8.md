---
id: 5079da7c-d268-448a-a639-3dab062b39c8
date: 2026-12-31
---
## 2026-12-31 — The rail counts the sessions the menu bar knows, and reads no list for it

**Why**: an agent in a terminal outside Atlas waited, the menu bar said so, and the rail of the same app counted nobody until For you was opened.
**Prior**: `37ad7ca2` stands: the page asks for the session list only while it is visible. Its falsifier, a read while no screen is visible, is not met, for the count asks for none. The menu bar's own read (`.claude/rules/surface-exceptions-workshop.md`, fifth exception) keeps its times and its switch.
**Decision**: the watch of the menu bar tells the page, for each repository of a chosen folder, its checkouts and the chosen folders in it, how many sessions wait, and the ids of Atlas's own tasks among them. The rail shows that number while For you is closed and the page's own list while it is open. No name, process, state or time of a session goes with it.
**Dissent**: the rail is right on macOS with the menu bar item alone; elsewhere it still counts only while the page is open. A second reader with its own timer would cover those, and would read the list all day for a number.
**Falsifier**: a list read that would not have run without the rail; a word of a session reaching the page this way; or the rail and the open page disagreeing for longer than one look of the menu bar.
**Owner**: the repository owner, who has not seen it yet; decided by the two agent sessions that led and built it.
