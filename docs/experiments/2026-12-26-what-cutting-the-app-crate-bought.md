---
title: "26 crates cut from one: small edits faster, full builds dearer"
doc_type: experiment
status: historical
area: product
id: 2026-12-26-what-cutting-the-app-crate-bought
date: 2026-12-26
subjects:
  - app crate
  - area crates
method: trial
metrics:
  area_edit_s_median_before: 10.42
  area_edit_s_median_after: 2.14
  area_edit_ginstr_median_before: 105.8
  area_edit_ginstr_median_after: 12.7
  change_app_build_s_median_before: 7.8
  change_app_build_s_median_after: 7.7
  change_app_build_ginstr_median_before: 112.3
  change_app_build_ginstr_median_after: 239.3
  change_tests_build_s_median_before: 13.2
  change_tests_build_s_median_after: 7.0
  change_builds_cpu_s_median_before: 34.5
  change_builds_cpu_s_median_after: 51.1
  change_tests_run_s_median_before: 151.6
  change_tests_run_s_median_after: 27.7
  change_tests_run_pairs: 12
  clean_app_ginstr_before: 3902
  clean_app_ginstr_after: 4142
  clean_tests_ginstr_before: 4710
  clean_tests_ginstr_after: 5632
  trial_tokens_k_mean_before: 220.1
  trial_tokens_k_mean_after: 240.8
  commands_lost: 0
verdict: inconclusive
links:
  - docs/architecture/migration.md
  - docs/experiments/2026-12-24-architecture-change-trial.md
  - docs/experiments/2026-12-25-architecture-change-trial-repeated.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: 13
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "implementer: opus medium"
  ci_runner: none
  base_commit: "8533ebd88c"
---

# 26 crates cut from one: small edits faster, full builds dearer

## Question

A crate is the unit the Rust compiler builds as a whole. What did cutting 26 out of our desktop app's one large crate buy?

- One changed line inside an area reaches its built tests in 2.1 s, before 10.4 s.
- A real change rebuilds the app no quicker (7.7 s, before 7.8 s), and its builds burn more CPU (51.1 s, before 34.5 s).
- Running its tests takes 27.7 s, before 151.6 s, partly because fewer run.
- A build from nothing takes 6 to 20 % more work; we had allowed 5 %.
- A feature is no cheaper for an agent. Nothing was lost.

We wanted nine tenths less. No row reached it.

## Why it mattered

The app crate held about 278,000 lines with tests, and any edit compiled it all again.

## Method

*Before* is `e02cdc8fae`, *after* `8533ebd88c`. An **area** is a part of the app, such as automations; there are 15,
the largest cut again. The marks were fixed in `1814942619`, when only a pilot crate had left.

- **Area:** one harmless line in each area's most often changed file, then its tests built.
- **Real change:** the last 20 landed changes to the app's Rust code, drawn beforehand, replayed as one line in
  the files it had touched: the app built, then the tests of the touched crates.
- **From nothing:** an empty build folder, the app, then every test.
- **Feature:** two fresh agents a side got one brief; none knew of the comparison.

Debug builds, 6 jobs, three rounds a side in swapped order; figures are medians. We also count processor instructions (G,
a thousand million), which other work on the machine moves less than seconds.

## Results

| | Before | After | Mark fixed beforehand | Verdict |
|---|---|---|---|---|
| Edit in an area | 10.4 s, 105.8 G | 2.1 s, 12.7 G | large: a tenth; none: over three quarters | between |
| Real change: app | 7.8 s, 112 G | 7.7 s, 239 G | large: a tenth; none: under 10 % saved | **none** |
| App and tests built | 21.0 s, 297 G | 15.5 s, 462 G | the same | between in seconds, **none** in work |
| From nothing: app | 89 s, 3,902 G | 80 s, 4,142 G | at most 5 % dearer | **failed**, 6 % |
| Then all tests | 81 s, 4,710 G | 96 s, 5,632 G | the same | **failed**, 20 % |
| Feature: files edited | 16, 16 | 13, 16 | fewer files, no more tokens | **none** |
| Thousand tokens | 230, 210 | 237, 244 | | |
| Folder opened | 0.46 s | 0.44 s | at most 5 % dearer | passed |
| Program size | 71.5 MB | 73.2 MB | the same | passed, 2.4 % |

**Areas.** All 15 got quicker, 10.3 to 10.7 s before, 1.4 to 3.3 s after. In instructions six went below a tenth,
in seconds none.

**Real changes.** The two builds together were quicker in 20 of 20, with less CPU in 2. The median change takes
58 compile steps, before 10. Our guess, not measured: an edit low down compiles every crate above it.

**Tests run.** The median fell from about 4,025 tests to 861, much like the time, so fewer tests are the likely main
cause. Nine of 12 *before* runs also had failing tests; the other three took 133 to 169 s.

**From nothing.** App and tests together took as long (174.7 and 174.3 s), with 14 % more instructions.

**Feature.** Two of the three files fewer were test stand-ins one agent forgot.

**Nothing lost.** All 337 commands and 101 operations remain. Eight test names are gone, each renamed or replaced. A
tester who had not seen the change found no fault from it in any moved area, but tried no real agent account, stored key
or local model.

## What we changed

The cut (#5284, #5320, #5321, #5343) stays. No further crate is cut for speed until a build from nothing is
back within 5 %. One more, #5344, had landed before we knew.

To check again, count instructions from an empty `target`:
`cargo build -p ontology-atlas`, then `cargo nextest run --workspace --no-run`.

## What it does not show

- **What the cut alone did.** 58 merges lie between the commits, 54 of them other work, and the Rust code grew by 4 %.
- **Which faults the shorter test run misses.** It leaves out the tests of crates that depend on the touched ones.
  Before, those in the app crate ran. CI runs more.
- **Tests run for all 20 changes.** We stopped after 12, one round each: the older tests start fake programs, which
  brought down the macOS program check.
- **The first round, which the median hides.** After a full build two areas were slower: 10.5 to 26.6 s
  and 11.5 to 20.4 s. Over all areas, instructions rose from 1,590 to 2,988 G. Likely, building one crate alone
  picks other options for its libraries.
- **Agents in general.** Two a side is few, and all four loaded some rules from the new side.
- **A quiet machine.** Other sessions worked on this one Mac, load 3 to 13.
- Real edits, two equal sides compared, Linux or Windows. We made the cut and measured it.

## Sources

- The run's archive, outside the repository: `results.jsonl` (builds and test runs), `sample.json`,
  `harness-notes.md`, app logs, trial patches and usage. The load is from its notes, not a log.
- Commands, operations, test names: the two commits. The walk: #5343, at `0bf0ee0b7b`, before the merge.
- Earlier trials: [first](2026-12-24-architecture-change-trial.md), [repeated](2026-12-25-architecture-change-trial-repeated.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
