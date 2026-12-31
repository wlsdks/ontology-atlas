---
id: 2d7c7113-6acc-4d34-bda2-05668a76b038
date: 2026-12-31
---
## 2026-12-31 — A merge waits for its short checks alone; a red whole run of main is repaired or reverted in two hours

**Why**: owner, 2026-12-31: merging is heavy. Required checks take 4.7 min (median since 12-26), but nine of 13 integration pull requests waited 1 to 182 min more for whole runs started by hand. On `main` those runs stayed red: Rust 44 %, browser 20 % of 12-24 to 31. 13 of 45 red Rust runs failed at the Windows lint or the Linux compile.
**Prior**: overturns `f08c7179` (all sessions in one branch, checked whole twice). Narrows `62a3deef` (no browser spec before a merge) and `34fbac4d` (no Windows or Linux app job on a pull request). Keeps `32da0cde`, `c98a436f`, `29c6a102`.
**Decision**: every pull request waits for its own checks alone. A Rust change also lints on Windows and compiles and lints the app on Linux; a website change runs `website-browser.yml`; `pnpm pr:land` waits for any check of the head. After an integration branch it starts both whole runs of `main`. A red one holds no merge, goes before other work, and after two hours the merge that broke it is reverted (`pnpm main:health` says when). `pnpm desktop:release` prepares nothing that holds a red whole run's commit until a later one is green. No check is removed.
**Dissent**: a Windows, Linux or screen fault of an integration branch is found up to half an hour after the merge, not before. Tools name the two hours, none enforces them. A Rust pull request costs about nine machine minutes more. A release waits for `main`'s run even when it carries the repair.
**Falsifier**: in two weeks the whole Rust run is still red over 15 % of the time; three red runs pass two hours without a revert; or the new jobs keep the median Rust pull request over two minutes past its Checks.
**Owner**: Stark
