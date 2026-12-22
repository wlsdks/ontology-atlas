---
id: e2222feb-4a80-4c53-9a03-15a850f04bc0
date: 2026-12-22
---
## 2026-12-22 — The page of running sessions becomes Monitor, in four tabs with one selected session

**Why**: On 2026-12-22 the owner refused the shipped page: its look, its name, and CPU, memory and ports at the bottom where they are hard to see. The owner asked for several tabs and a mode like a stock chart, then approved the drawn direction and the name.
**Prior**: Replaces the layout of `236a2b21` (one list on a shared 15-minute clock with a This computer panel) and the name in `5b83163d`. From `236a2b21` it keeps what counts as a sign of work, the step as written, the fixed row heights and the activity read. From `5b83163d` it keeps the tile's place, the route, `g w` and Agents as agent setup. `0b5b52b6`, `ed30a160` and `1607f967` stand.
**Decision**: `/work-status` is named Monitor in English, and the Korean word for the state of work the owner approved. It has four tabs: Sessions, Timeline, Resources, Worktrees. Sessions opens first and is not replaced by a remembered tab. CPU, memory and ports stand in the toolbar of every tab. One selected session is a mark on all four tabs, never a filter. The address holds the tab and a key counted by the page, never a pid, a name or an agent program's session id. No row moves under the pointer or focus, and an answer button that appeared, moved or changed its request ignores presses for 500 ms. Resources uses bars and the Timeline a line, by the lead's choice. The spec is `docs/specs/2026-12-22-work-monitor.md`.
**Dissent**: Readers of the English name heard server monitoring in 5 of 8 cases, and some Korean readers wondered whose work it is. The readers were models, not people. A selection carried across tabs is a state to notice and clear. The field of files covers only the one step in five that certainly names a file.
**Falsifier**: In the owner's first week they open Activity Monitor or a terminal to learn who needs them, what is loud or who holds a port. Or a press meant for a row answers a request.
**Owner**: Ontology Atlas owner
