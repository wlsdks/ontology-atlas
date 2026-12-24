---
id: fddca28e-ad81-4ef1-b5d7-5f77a03c093c
date: 2026-12-24
---
## 2026-12-24 — A train carries only heads green on their own CI, and a missing Mac holds a landing ten minutes

**Why**: 2026-12-21 to 24, 52 trains landed and 64 closed unmerged; queue to merged was 66 min p50, 239 p90. 17 of 18 pull requests ejected alone for a real failure had no earlier CI verdict: one labelled runs none. 19 trains fell to a macOS job no runner took, 757 minutes.
**Prior**: narrows 2026-09-26 (87a94add) and 2026-12-11 (e7a052c4): the label no longer precedes a verdict. Their merge rules, bisect and skipped-is-not-green stand. 6b8b7fd6 moved macOS to `main`.
**Decision**: `pnpm pr:land` labels a head once its own CI is green, or once it runs with `--no-wait` or an unconducted queue. A train takes only labelled heads that are green: a running one keeps its place, a red one goes back, and one no run judged goes back for a waiting lander to run and queue again. When only macOS Rust jobs that no attempt gave a runner are missing after ten minutes, the landing goes on and says so. Its push run on `main` asks for a Mac again, and `pnpm main:health` names the newest push whose macOS jobs failed or got none until a run of every crate passes. A macOS job that ever started is awaited; no Linux or Windows job is left out.
**Dissent**: one more CI run for each queued pull request, placed by its green run, not its arrival. A conductor waiting for a queued head's CI holds the landing lock, so a full-plan change cannot merge directly meanwhile. The ten minutes can pass twice, on the own run and the train. A macOS-only defect can reach `main`, and its run there may get no Mac either: 11 of 24 that asked did not, 2026-12-22 to 24.
**Falsifier**: over 50 trains, over a quarter close for a failure one pull request had alone; `pr:land` to merged through a train not under 45 min p50; more than two unchecked landings a week break macOS on `main`; or `pnpm main:health` leaves one unnamed for six hours.
**Owner**: Ontology Atlas owner.
