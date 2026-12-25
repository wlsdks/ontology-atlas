---
id: eac1fff5-c2bc-406d-aa34-c9059bd74848
date: 2026-12-25
---
## 2026-12-25 — A harness version holds only what the agent reads, and the map compares two of them

**Why**: the owner, 2026-12-25, wants a harness saved as v1 and v2 and chosen per agent model, and it must not be hard. Three directions were drawn and four questions put; the owner took the recommendation on all four the same day.
**Prior**: nothing in code saves or switches a set of harness files. Stands beside `3b55c4d4` (a history of hooks per settings file), `ffd59b03` and `e47518a9`. Changes neither `aa764ca0` nor the thirteenth exception.
**Decision**: (1) a version holds instruction files and rules; permissions, hooks and settings are always the folder's own. (2) On screen it reads "Rules v2", under the menu Harness. (3) Two versions are compared on the map with only the difference lit, and nothing says which is better. (4) It comes after 2.18.0 and after the plan for several projects: a one-day trial with a real model, then slice 1 of `docs/specs/2026-12-25-harness-versions.md`, for Claude Code. This settles the plan. Building starts on the owner's word, and that change brings the records for what Atlas may write into a task's worktree and for the start line.
**Dissent**: hooks and permissions are part of what people call a harness, so a version without them is not the whole of what was asked for. A path that grows from v1 to v3 shows better that the tool gets stronger, but it says that newer is better.
**Falsifier**: in the trial a session reads a text that was not picked, or a denied file opens; or four weeks after slice 1 hardly anybody has saved a second version.
**Owner**: the repository owner, 2026-12-25
