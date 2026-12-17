---
id: 29c6a102-5a6b-4c8f-b1b8-d9f65afd365f
date: 2026-12-18
---
## 2026-12-18 — The whole browser run runs nightly on main, a landing starts it when the schedule has not, and GitHub's cancelled jobs rerun once

**Why**: owner, 2026-12-18. The v2.17.0 release was held for about two hours on 2026-12-17: four specs that the same day's merges had made stale surfaced only in the release's own whole browser run, which meets the falsifier of 9e98e3bf ("a stable release blocked by a browser defect merged … earlier"). The same night, GitHub left macOS jobs without a runner three times (the Intel MCP signing job and browser shard 2 twice); each ended `cancelled` inside a `failure` run and waited for a person to rerun it.
**Prior**: overturns the `e2e.yml` half of 9e98e3bf ("no workflow carries `schedule:`"); its other workflows stay dispatch- or push-started. Keeps 62a3deef's release gate, shards and quarantine.
**Decision**: `e2e.yml` runs a whole run every night at 19:40 UTC on main, planned as a whole dispatch and titled as one. Because GitHub documents schedules as best-effort (the 2026-10-30 to 2026-12-08 gap), `pnpm pr:land` also dispatches one after a merge when none is in flight and main's newest whole run is over 24 hours old (`startWholeRunIfDue`). The release browser gate counts a nightly run on its commit. `rerun-lost-jobs.yml` reruns the failed jobs of a Browser suite, Release Desktop, Checks, Linux or Windows run once, when its first attempt ended `failure` with a job `cancelled` (`scripts/ci/rerun-lost-jobs.mjs`).
**Dissent**: a nightly run takes three of the free account's five macOS slots for about 15 minutes, which can slow a late pull request's macOS lanes. A real timeout also ends `cancelled`, so it is retried once before anyone looks.
**Falsifier**: a stable release blocked by a stale spec merged more than a day earlier; a week with fewer than five whole runs on main; an automatic rerun that hides a defect a person needed to see.
**Owner**: Stark
