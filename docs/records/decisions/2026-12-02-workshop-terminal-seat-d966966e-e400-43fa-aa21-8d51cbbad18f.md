---
id: d966966e-e400-43fa-aa21-8d51cbbad18f
date: 2026-12-02
---
## 2026-12-02 — Workshop's hosted terminals get a seat of their own: list, terminal, closable column

**Why**: owner, 2026-12-02: D1's list-beside-terminal pictures were turned down as somehow off; of three redrawn directions, an independent review ranked the list, terminal and closable column first, and the owner approved its second drawing (direction A).
**Prior**: narrows d3de3e43 (`docs/specs/2026-12-01-workshop-terminals.md`): reverses its D1 layout (a centred detail dialog, a terminal that takes the board's place and hides to bring it back, a start press only in rooms). Re-scopes `docs/DESIGN-SYSTEM.md`'s held Don't on reviving the app-embedded terminal dock: Workshop's Terminal seat is the one terminal surface allowed. Adds a kept value to exception `hosted-agent-terminal`.
**Decision**: with the hosted-terminals switch on, Workshop's view switch gains a first seat, Terminal; with it off Workshop opens on By folder as today. The seat is a start-order agent list with a card for the next wait, the selected agent's real terminal in the centre with a line of what Atlas heard under it, and a closable column that says why it waits, what it changed and lets the person end it after one question. Nothing of Atlas is drawn over, or positioned from, terminal content. Wait ages redraw on one 60-second tick that lives only on that seat and calls nothing. The terminal holder keeps, in memory only, the names and times of the last hour's words for each live session, at most 256 entries, never on disk.
**Dissent**: the review's runner-up kept one large terminal with three watched ones, the closest to a terminal-first tool; it needs four live terminals against the first version's one, and comes back as a one-tile preview with two to four panes (W4).
**Falsifier**: on the beta walk the owner opens By folder to find which agent waits, or the column is closed in most sessions while the person still leaves Atlas to see what an agent changed.
**Owner**: Stark
