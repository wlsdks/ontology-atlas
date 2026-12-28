---
id: a40bdba8-ac55-4704-9598-0504d7abfa61
date: 2026-12-28
---
## 2026-12-28 — A person has a constellation of their own, and later a score and rank that only they see

**Why**: the owner asked for a rail screen that shows their own growth with agents, for fun: abilities, a rank that rises and falls, and the days spent with an agent. They saw a sketch and agreed to overturn the earlier limits for it.
**Prior**: overturns two parts of `889161ed`, for this screen alone: no points, and no level for the person. The rest of it stands: a level changes no permission; no streaks, no ranking of people. Harness keeps "no score". `e9cdf138` (the game) stays retired.
**Decision**: a destination `/my-constellation`, in the app. First slice: abilities as stars, each as far from the first recorded week as the person's best week went beyond it, over a year of days worked with an agent. Counts alone, from the project's Git history and Improve's stored figures; it stores and sends nothing. Rest costs nothing. An ability with no source is not drawn. Score and rank are a later slice, moved only by whether merged work held for two weeks, never by commits, tokens or days.
**Dissent**: feedback that one fell short lowers interest most (Deci, Koestner and Ryan 2001, cited in `docs/specs/2026-12-25-level-that-goes-both-ways.md`). A quick count here since 2026-11-25 gave 18 misses in 2,580 pieces, most of them joined merges touched by an unrelated repair: a score on that rule would blame wrongly.
**Falsifier**: the owner no longer opens it unasked in the fourth week after release; or, before a score is built, calls fewer than 14 of 20 misses right.
**Owner**: the repository owner, 2026-12-28
