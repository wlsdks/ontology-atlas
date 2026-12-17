---
id: aa85e40e-a09b-4da9-bd64-d4742cf8ebd4
date: 2026-12-17
---
## 2026-12-17 — The code rail groups by what is read, the work loop, and what is set up once; Workshop is back

**Why**: owner, 2026-12-17 (in Korean): "this order is very strange, let's improve it right now", and they looked for Workshop on the rail, could not find it, and asked whether they had had it removed. That is fa0dec3e's falsifier. The 2026-12-14 order mixed reading pages with work pages (Changes second, Overview fourth) and put Git among tools set up once.
**Prior**: narrows 2d0c659b (Map, Changes, Unknowns, Overview, Wiki, then Agents, Harness, Git). Reverses fa0dec3e for Workshop only; Automations stays off the code rail except while a run is going or unread.
**Decision**: the code rail reads Map, Overview, Unknowns, Wiki; after a gap Workshop, Changes, Git (an agent works, you recheck, you commit); after another gap Agents, Harness, and Automations last while busy (`RAIL_ORDER`, `RAIL_GROUP`, `railGroupStarts`). A tool group of one tile joins the next, so the wiki and organization rails read their own pages, then Git, Agents, Automations. Workshop gains a one-line hint.
**Dissent**: Changes drops from second to sixth, which 2d0c659b raised because it was buried; and a third group costs vertical room (measured: all nine tiles fit at the 1040×720 minimum window).
**Falsifier**: a walkthrough shows a developer who cannot find what to recheck within a minute, or a tile cut off at the minimum window height.
**Owner**: the owner asked for the change on 2026-12-17; the lead chose the order with the spec-writer's review, and the owner confirms this record in the pull request.
