---
id: ef256d25-b7af-4ece-8155-c4b1907c1f06
date: 2026-12-25
---
## 2026-12-25 — The cut of the app crate starts at what the others stand on, and has no crate for helpers

**Why**: measured by leaving out each module's tests, and estimated from two weeks of commits, `git` would save a build the most (about 30 %), `work_status` 21 % and `llm` 11 %. The owner asked for the order again with those figures. The edges decide it: `git` uses `vault` and `llm`, `vault` uses the built-in model of `llm`, `work_status` uses `git`. 5,094 lines must be out before `llm` can leave, 68,494 before `git`, 179,346 before `work_status`.
**Prior**: corrects `689a8bbe` in three points and keeps the rest: eleven crates, not twelve; the helpers go to the foundation crates of S32 in `docs/architecture/migration.md`, not to a ground crate; and the pilot is 19,696 lines, not 36,782.
**Decision**: `model-calls` leaves first: the half of `llm` that others stand on, with the sent log and the key store. The agent turn waits for the vault's tools, which it uses. After it, S40 starts only on the owner's word, given on build times measured before and after.
**Dissent**: the first cut is the one that saves least, so it cannot show the gain that would pay for the rest. Taking the types of a granted folder out alone, to free `git` sooner, was refused: it would cut a grant from what it opens, and `vault` would still need `llm`.
**Falsifier**: a changed line in `model-calls` builds its tests in over a tenth of the app's instructions; or a key, a stored file, a request or a right differs after the move.
**Owner**: Stark
