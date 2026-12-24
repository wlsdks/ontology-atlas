---
id: c98a436f-90a5-4f27-90ad-4210386bd4de
date: 2026-12-25
---
## 2026-12-25 — Main is checked at most once an hour, started by a landing, and a release reads no such run

**Why**: owner, 2026-12-24: 80 % less machine time, later discovery accepted. In one hour with ten merges (2026-12-24 14:19-15:21 UTC) runs of pushes to main took 116 machine minutes, most of them repeating what the pull request had passed.
**Prior**: overturns the runs on every push to main of 9e98e3bf and narrows 2b2600a6: `require-green-ci` no longer reads the `Checks` run of the release commit, because an hourly run need not stand on it and the full-set run it also requires holds every lane. Keeps 34fbac4d.
**Decision**: `main-checks.yml` sends one `check-main` event, which starts `checks.yml`, the portable part of `windows-beta-check.yml`, `deploy-pages.yml`, `dependency-audit.yml` and `acp-registry.yml` as runs of their own. `pnpm pr:land` asks for it after a merge when none started for an hour, and at once for `--repairs-main`; a head with a run starts nothing. The schedule is only the backstop. Its one job holds `contents: write`, which GitHub asks for a repository event, checks nothing out and runs no action. A distinct event keeps these runs apart from manual full-set and whole runs, which share `workflow_dispatch`.
**Dissent**: `contents: write` is a wider token than the `actions: write` a `workflow_dispatch` would need. The last merge of an evening waits for GitHub's schedule, hours or, as from 2026-10-30 to 2026-12-08, weeks, unless somebody lands or reads `main:health`. A release's full-set run compares its ratchets with no older commit, so growth is judged there by the ceiling alone; only `main`'s hourly run sees growth below it. A new advisory against a Rust package turns the Rust run red within an hour and then holds every merge, also of changes that touch no Rust.
**Falsifier**: a red main holds merges for more than an hour twice in a week; main's runs take more than half of their former minutes over a working day.
**Owner**: Stark
