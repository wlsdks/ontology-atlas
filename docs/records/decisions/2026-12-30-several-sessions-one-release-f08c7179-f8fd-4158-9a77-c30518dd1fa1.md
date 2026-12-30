---
id: f08c7179-f8fd-4158-9a77-c30518dd1fa1
date: 2026-12-30
---
## 2026-12-30 — Several sessions that go out in one release join one branch and are checked together

**Why**: owner, 2026-12-30, as nine branches of six sessions were to go out as 2.22.0. Each session ran every check of its own branch, and they waited for the computer's one slot for heavy work: one merge with its light checks took 25 minutes, most of it waiting. The trees so checked were not the one that ships.
**Prior**: an exception to `32da0cde`, whose branch of at most four slices, landed the day it opened, stands for the work of one session. Keeps `77b860b5`'s single CI run and `9f2c7994`'s merge commits.
**Decision**: where the owner asks that what several sessions are doing goes out in one release, one session leads one integration branch that holds all of it, however many. Each session runs only its light checks and hands over a commit. The lead merges with a type check alone, and once every branch is in runs everything once, has all failures repaired together and runs everything once more (`.agents/skills/integrate/guides/several-sessions.md`). A session that works alone goes on as before.
**Dissent**: faults of nine branches show at once and late, and it is harder to say whose they are; the merge is as large as those `32da0cde` found slow; and one late branch holds the rest back.
**Falsifier**: the first two such releases need more than three full runs each, or a fault reaches a release that the checks of its own branch would have named.
**Owner**: Stark
