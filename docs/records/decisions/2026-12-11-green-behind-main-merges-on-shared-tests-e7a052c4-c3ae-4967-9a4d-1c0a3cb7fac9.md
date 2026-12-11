---
id: e7a052c4-c3ae-4967-9a4d-1c0a3cb7fac9
date: 2026-12-11
---
## 2026-12-11 — A green head behind main merges directly when the tests both sides reach pass

**Why**: over three days, fast-path pull requests merged 0.4 min (p50) after their CI; train-path ones waited 17 min p50 and 97 min p90. When several land at once the first merges and every other green one fails `contains-main`, so it reruns CI in a train. Branch protection is not strict, so GitHub merges a behind head.
**Prior**: overturns the `contains-main` requirement of 2026-11-18 (4fc75f5b), which stays an instant pass. Its own-CI wait, rerun and hand-back stand, as do the 2026-09-26 train (87a94add) as fallback and 2026-10-05 merge commits (38273453).
**Decision**: a green head behind `main` merges directly when its trial merge is clean, it shares no changed file with `main` since the merge base, no train overlaps it, CI plans no full lanes, neither side changed a root input (lockfile, `package.json` outside `scripts`, tsconfig, Vite/Vitest/ESLint config, workflows), both sides did not change `src-tauri/`, and `shared-tests-pass` holds: the unit, contract and `node --test` files the import graph says reach both sides pass in a detached worktree of the trial merge, printed with their command; an empty set passes and says so. The last check and the merge run under the fast-path lock, which a train's merge also takes; if `main` moved before it, the shared tests for the new `main` run outside the lock, up to three times, before the train. The merge pins the head `sha`; GitHub's merge API takes no base.
**Dissent**: the import graph misses dynamic loads and non-code reads, so a break it cannot see reaches `main` and only the post-merge run catches it. Contracts that start the MCP program fail in the trial worktree unless the checkout lends an identical current program; those pull requests take the train. The shared run costs 10-25 s locally.
**Falsifier**: a post-merge Checks run on `main` red because of two disjoint pull requests that each merged green; or over 20 landings the train share of green pull requests not below half.
**Owner**: Ontology Atlas owner.
