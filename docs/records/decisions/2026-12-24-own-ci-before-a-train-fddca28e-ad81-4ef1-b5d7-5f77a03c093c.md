---
id: fddca28e-ad81-4ef1-b5d7-5f77a03c093c
date: 2026-12-24
---
## 2026-12-24 — A train carries only heads green on their own CI, and a missing Mac holds a landing ten minutes

**Why**: 2026-12-21 to 24, 52 trains landed and 64 closed unmerged; queue to merged was 66 min p50, 239 p90. 17 of 18 pull requests ejected alone for a real failure had no earlier CI verdict: one labelled runs none. 19 trains fell to a macOS job no runner took, 757 minutes.
**Prior**: narrows 2026-09-26 (87a94add) and 2026-12-11 (e7a052c4): the label no longer precedes a verdict. Their merge rules, bisect and skipped-is-not-green stand. 6b8b7fd6 (macOS hourly on main) is the net.
**Decision**: `pnpm pr:land` labels a head once its own CI is green, or once it runs with `--no-wait` or an unconducted queue. A train takes only labelled heads that are green: a running one keeps its place, a red one goes back, and one no run judged (a push while queued, an older `pr:land`) goes back for a waiting lander to run and queue again. When only macOS Rust jobs without a runner are missing ten minutes after the last other check, the landing goes on and says so; the push run on `main` plans the same jobs. A macOS job that started is awaited; no Linux or Windows job is left out.
**Dissent**: one more CI run for each queued pull request, placed by its green run, not its arrival. A macOS-only defect can reach `main` and is found by its run there, later when that gets no Mac either, as 11 of 24 push runs that asked for one did from 2026-12-22 to 24.
**Falsifier**: over 50 trains, over a quarter close for a failure one pull request had alone; `pr:land` to merged through a train not under 45 min p50; more than two unchecked landings a week break macOS on `main`; or `pnpm main:health` leaves one unnamed for six hours.
**Owner**: Stark
