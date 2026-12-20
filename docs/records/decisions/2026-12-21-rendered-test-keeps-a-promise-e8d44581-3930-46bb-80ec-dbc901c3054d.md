---
id: e8d44581-3930-46bb-80ec-dbc901c3054d
date: 2026-12-21
---
## 2026-12-21 — A rendered test keeps a promise or goes

**Why**: jsdom was ~75% of unit-test CPU (~700 CPU-s a run, 170-190 s of it environment setup) while the owner's Mac ran hot under parallel agents. An audit found 277 jsdom files asserting wiring, copy, classes or markup; Orca keeps tests only where a silent regression is costly, never for UI wiring (experiment `2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks`). Agents read 251 of them: 174 deleted, 60 cut to their promise tests, 17 kept; ~1,470 tests, an estimated 26% of jsdom CPU.
**Prior**: Sharpens `.claude/rules/testing.md` priority 3 and its one-test-per-behaviour rule; keeps design gates, map-motion simulators, contracts and files a rule requires.
**Decision**: A jsdom test exists only for a promise nothing else catches: disk writes, approval, undo, write review, permission or security boundaries, what leaves the computer, keyboard, focus or accessibility contracts, a named regression, an ordering guarantee. Wiring, copy, classes, markup and pass-through get none; logic moves to node. Promise tests from deleted files moved into the module's kept test.
**Dissent**: Wiring and copy regressions now surface in release-time browser specs or review. Audit precision was 60-70%. The 26 change-briefing files and 179 move-to-node files remain.
**Falsifier**: Within 30 days a shipped regression one of the 174 deleted files asserted, or the Unit · Contract shard median not 10% below 144-159 s over the next 20 Checks runs.
**Owner**: Ontology Atlas maintainers.
