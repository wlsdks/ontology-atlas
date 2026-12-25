---
id: 689a8bbe-f610-4d87-8ffc-fe302a81d627
date: 2026-12-25
---
## 2026-12-25 — The app crate is cut into twelve named crates, once what guards its code can follow

**Why**: the crate grew from 93,869 to 276,358 lines in 14 days while a module was to leave it only when its own slice needed that. One changed line there takes 8.1 s to a built test program; in a crate of 27,048 lines 0.8 s, with 90 % fewer processor instructions. The owner asked for 90 % less, and said that reaching it must not break anything else.
**Prior**: overturns the trigger of `docs/architecture/layers.md` 4.4 (alternative C, 2026-12-21), and keeps its five places and its lists. `4ad7e639` stands for services: the twelve are the app's own code along the edges it has today, not services with none.
**Decision**: twelve crates by the names the modules have, each whole, from the bottom up, in S38 to S41 of `docs/architecture/migration.md`. S38 comes before any move: the lints, the security review and the counts that now hold only under `src-tauri/src/` hold wherever the code stands. The grant of a folder is never cut from what it opens. A step that changes behaviour, stored data, rights, tests, or a build from nothing beyond 5 % is not taken.
**Dissent**: finer cuts, 50 to 120 crates with ports, compile again 90 % fewer lines over the changes that really landed, where this one promises it for one changed line. And counted with every crate, the finest cut replayed, 63 crates, saves only about 12 % at the median.
**Falsifier**: the pilot (S39, 36,782 lines) builds one changed line in over 15 % of the app's instructions, or a crate of at most 27,000 lines in over a tenth; a build from nothing grows by more than 5 %; or a fault reaches `main` that a rule of the app's folder had refused before the move.
**Owner**: Stark
