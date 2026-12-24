---
id: 6b8b7fd6-fd8f-4e2a-bd2a-0bd69a8874a6
date: 2026-12-24
---
## 2026-12-24 — The macOS Rust jobs run hourly on main, and before merge only for macOS-only code

**Why**: owner, 2026-12-24. Of 118 pull-request runs with macOS jobs from 2026-12-20 to 23, 48 lost one for want of a runner; the 69 green measured runs took 57.7 minutes at p90 (median 15.9) against 14.7 (11.2) without macOS, and one failure of the six was macOS's alone. #4977 waited hours on a macOS lint no runner took.
**Prior**: overturns 9e98e3bf's "no workflow carries `schedule:`" for `windows-beta-check.yml`, as 29c6a102 did for `e2e.yml`; narrows 2975491a, whose plan no longer starts macOS for every selected crate. Keeps 2975491a's full manual run per release and 62a3deef's `Required checks`.
**Decision**: `windows-beta-check.yml` runs at minute 23 of every hour on main: every crate, macOS lint and tests, nothing on Windows or Linux beyond the plan, rustfmt and audit; it reuses only a scheduled run of the same tree, and one that is running is never cancelled. A pull request or push starts the macOS jobs only for a file no other system compiles or reads (`rust-macos-files.mjs`), the toolchain, this workflow and its planner. A release never counts a scheduled run. Because GitHub fired no schedule from 2026-10-30 to 2026-12-08, a landing dispatches a full run when no hourly or manual run has started on main for six hours, and `main:health` names a red or missing one.
**Dissent**: a macOS defect in a shared file's `cfg` branch reaches main and is found up to an hour later, by when several merges may lie on it; the local lanes on the maintainer's Mac catch most, but a pull request opened elsewhere has none. The hourly run takes two of five macOS slots.
**Falsifier**: measured the same way on 2027-01-07, pull-request p90 is not under 20 minutes; or macOS-only defects reach main more than twice in a week; or a release's own full run is red on macOS for a defect an hourly run had missed.
**Owner**: Stark
