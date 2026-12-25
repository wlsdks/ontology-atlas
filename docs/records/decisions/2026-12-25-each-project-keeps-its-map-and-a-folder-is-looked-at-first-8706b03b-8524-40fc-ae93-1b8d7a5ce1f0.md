---
id: 8706b03b-8524-40fc-ae93-1b8d7a5ce1f0
date: 2026-12-25
---
## 2026-12-25 — Each project keeps its own map, and a picked folder is looked at before it opens

**Why**: the owner, 2026-12-25, wants several projects used at once, with terminals across them. A folder may hold unrelated projects mixed together or be picked by mistake, so a window should show first what is there and let the person choose. Four questions were put; the owner took the recommendation on all four the same day.
**Prior**: stands beside `96a5599f`, `c7fa3bb3` and `1468b60b` (Work and Monitor already name other projects) and `c80cd8a5` (several projects inside one folder's map). A project still has one source of analysis or none.
**Decision**: (1) every project keeps its map in its own repository; projects are seen on one map only when the person asks, drawn from their own maps and never saved as another. (2) All projects are shown as small maps, not as a list or a table. (3) A person's answer about a link is kept in the repository of the project that uses the other. (4) First comes the window that lets a person choose, with tasks and terminals for all; the shared map comes after it. This settles the plan in `docs/specs/2026-12-25-several-projects-at-once.md` and `docs/specs/2026-12-25-choosing-projects-in-a-folder.md`, not the start of building. The key that (3) adds to the public format needs its own record.
**Dissent**: one map for all is one picture without a press. A list is quicker for a person with forty projects. Reading each project alone misses links that a reading of the whole might find.
**Falsifier**: on the owner's Mac fewer than 5 of 14 days have tasks in two or more repositories; or, of the first ten folders opened by others, more than three need over two rows changed; or on two real products fewer than 9 of 10 drawn links are right.
**Owner**: the repository owner, 2026-12-25
