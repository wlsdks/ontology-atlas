---
id: 1b909278-b6ba-4d6e-85a0-b4611d472f7e
date: 2026-12-12
---
## 2026-12-12 — Hex and the 3D tree leave the map's view switch; Neural stays

**Why**: owner, 2026-12-12 (in Korean): good planning asks what to remove so the product works best, and every feature costs learning time, screen complexity and chances to err. The map offers four views. Hex and the 3D tree do not serve the map's criterion, one true "A depends on B" without pointing (`docs/specs/2026-12-12-map-connections-first.md`), and add a choice before the first reading. Neural holds the only shipped "what would shake": it lights a selected concept's impact hop by hop, as the MCP `impact` tool does (`docs/features/map/canvas.md`, Neural).
**Prior**: overturns the Hex and 3D tree entries that 2026-11-25 67943dd9 left in the picker after it removed Domain structure. Keeps 2026-11-15 a2d8e1f4 (Neural as its own view).
**Decision**: Hex and the 3D tree leave the view switch. Neural stays. The same pull request moves its impact lighting into Flat, so Flat no longer needs Neural for it; whether Neural then leaves, and the switch with it, is a separate decision the owner takes after seeing Flat's impact. Whether the removed renderers are deleted or kept behind a setting is decided by the spec of Later 1.
**Dissent**: some people may read structure better on the hex board or in 3D, and with nothing collected there is no usage count to judge what removal takes away.
**Falsifier**: the Later 1 spec finds a question a codebase user asks that only Hex or the 3D tree answers, or the owner asks for one back within a month of the change.
**Owner**: the owner asked for this draft on 2026-12-12 and confirms or drops it in the pull request.
