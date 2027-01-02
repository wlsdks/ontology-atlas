---
title: Splitting 26 crates off our Rust app sped up edits in one area; full builds take more work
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

# Splitting 26 crates off our Rust app sped up edits in one area; full builds take more work

## In short

Rust compiles code in units called crates. We split 26 out of the large one of our desktop app to see what that saves.
A one-line edit inside one area now reaches its built tests in 2.1 s instead of 10.4 s. A real change rebuilds the app
no quicker, 7.7 s against 7.8 s, and its builds use more processor time. A build from nothing takes 6 to 20% more
work, and we had allowed 5%.

We had hoped for nine tenths less; no median reached it. The cut stays, but we make no more for speed until full
builds are back within 5%. All ran on one busy Mac, and 54 other merges lie between the two versions.

## Why we asked

The Rust code of the app stood in one crate of about 278,000 lines, tests included. Whoever changed one line compiled
all of it again.

## How we tested

We compared commit `e02cdc8fae`, before the cut, with `8533ebd88c`, after it. An **area** is a part of the app, such as
its automations. There are 15, and the largest was cut again.

- **Edit in an area.** We changed one harmless line in the file of each area that changes most often, then built its
  tests.
- **Real change.** We took the last 20 merged changes to the Rust code of the app, chosen beforehand. For each we
  changed one line in the files it had touched, built the app, then built the tests of the crates it had touched.
- **From nothing.** We built the app in an empty folder, then every test.
- **New feature.** Two fresh agents on each version got the same task. None knew of the comparison.

We set marks for a large effect and for none when only one trial crate had left, in commit 1814942619. Commit
1c23773f5a raised them before anything was measured, and the table below uses the raised ones.

**Environment.** Debug builds with 6 jobs, on a Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust
1.100.1. Each version had three rounds, in swapped order, and the figures are medians. We also counted processor
instructions (G, a thousand million), because other work on the machine moves them less than seconds. The load was 3 to
13. The agents that added a feature ran on an Opus model whose version we did not note.

## What we found

An edit inside an area got much quicker. It is the only row with a clear gain in both seconds and work. In the marks,
"large: a tenth" means that at most a tenth of the time or work before the cut is left, and "none: over three
quarters" that more than three quarters of it is left:

| | Before | After | Mark set beforehand | Result |
|---|---|---|---|---|
| Edit in an area | 10.4 s, 105.8 G | 2.1 s, 12.7 G | large: a tenth; none: over three quarters | between |
| Real change: the app | 7.8 s, 112 G | 7.7 s, 239 G | large: a tenth; none: under 10% saved | **none** |
| Real change: the app and the tests | 21.0 s, 297 G | 15.5 s, 462 G | the same | between in seconds, **none** in work |
| From nothing: the app | 89 s, 3,902 G | 80 s, 4,142 G | at most 5% dearer | **failed**, 6% |
| From nothing: then all tests | 81 s, 4,710 G | 96 s, 5,632 G | the same | **failed**, 20% |
| New feature: files edited, two agents | 16, 16 | 13, 16 | fewer files, no more tokens | **none** |
| New feature: thousand tokens, two agents | 230, 210 | 237, 244 | the same | **none** |
| Open a folder in the app | 0.46 s | 0.44 s | at most 5% dearer | passed |
| Size of the program | 71.5 MB | 73.2 MB | the same | passed, 2.4% |

### Edits in one area

All 15 areas got quicker. They had taken 10.3 to 10.7 s and now take 1.4 to 3.3 s. In instructions, six went below a
tenth. In seconds, none did. By the first, lower mark this row would have counted as a large effect.

### Real changes

Building the app and the tests together was quicker for all 20 changes, but only 2 of them used less processor time. The
median of that rose from 34.5 s to 51.1 s. The median change now takes 58 compile steps, where it took 10. We guess, and
did not measure, that an edit low down compiles every crate above it again.

We also ran the tests of 12 of the changes, one round each. The median fell from 151.6 s to 27.7 s. The number of
tests fell much alike, from about 4,025 to 861, so running fewer tests is the likely main cause. Before the cut, nine
of the 12 runs also had failing tests. The other three took 133 to 169 s.

### Builds from nothing and new features

The app and all tests together took as long as before, 174.3 s against 174.7 s, with 14% more instructions.

A new feature is no cheaper for an agent. One agent edited 13 files instead of 16, but two of the three it did not
edit were stand-ins used by tests, which it had forgotten.

Nothing was lost in the cut. All 337 commands and 60 operations of the app remain. Eight names of tests are gone, each
renamed or replaced. A tester that had not seen the change used every moved area of the app and found no fault from it.
It did not try a real agent account, a stored key or a local model.

## What we changed

The cut stays (#5284, #5320, #5321, #5343). We cut no further crate for speed until a build from nothing is back within
5%. One more, #5344, had landed before we knew this.

To check again, count the instructions from an empty `target` folder: `cargo build -p ontology-atlas`, then
`cargo nextest run --workspace --no-run`.

## What this does not show

- We cannot say what the cut did alone. There are 58 merges between the two commits, 54 of them other work, and the Rust
  code grew by 4%.
- We do not know which faults the shorter test run misses. It leaves out the tests of crates that depend on the touched
  ones. Before, those inside the app crate ran too. CI runs more.
- We ran the tests for 12 of the 20 changes only. The older tests start fake programs, which brought down the service of
  macOS that checks programs, so we stopped.
- The medians hide the first round. After a full build, two areas were slower than before the cut, as "Details" shows.
- Two agents on each version are few, and all four loaded some rules from the new version.
- Other sessions worked on this one Mac.
- We replayed no real edits and did not compare two equal versions. We did not try Linux or Windows.
- We made the cut and measured it ourselves.

## Details

In the first round, after a full build, two areas went from 10.5 to 26.6 s and from 11.5 to 20.4 s. Over all areas,
instructions rose from 1,590 to 2,988 G in that round. The likely reason is that building one crate alone picks other
options for its libraries.

## Sources

- The archive of the run, which is not public: `results.jsonl` (builds and test runs), `sample.json`,
  `harness-notes.md`, logs of the app, and the patches and token counts of the new features. The load comes from its
  notes, not from a log.
- The two commits: commands, operations and names of tests. #5343, at `0bf0ee0b7b`, before the merge: the walk through
  the app.
- Commits 1814942619 and 1c23773f5a: the marks.
- The earlier trials of adding a feature: [the first](2026-12-24-architecture-change-trial.md) and
  [its repetition](2026-12-25-architecture-change-trial-repeated.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-26, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the marks were fixed in commit 1814942619. Those asked for a quarter of the time or less for an edit in an area, and 30% less for a real change. Commit 1c23773f5a raised both to a tenth two minutes later, before anything was measured, and the table had used these.
