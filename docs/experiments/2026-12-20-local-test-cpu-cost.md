---
title: Sharing one jsdom window between test files broke at least 115 of 713 files
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-local-test-cpu-cost
date: 2026-12-20
subjects:
  - vitest:jsdom
  - cargo:profile.dev
method: trial
metrics:
  vitest_workers: 4
  subset_files: 332
  subset_wall_s_run_1: 22.78
  subset_wall_s_run_2: 16.41
  subset_cpu_s_run_1: 88.63
  subset_cpu_s_run_2: 73.70
  subset_environment_s_run_1: 40.92
  subset_environment_s_run_2: 30.23
  jsdom_files: 713
  jsdom_tests: 6226
  jsdom_wall_s_run_1: 151.32
  jsdom_wall_s_run_2: 141.50
  jsdom_cpu_s_run_1: 739.45
  jsdom_cpu_s_run_2: 691.15
  jsdom_environment_s_run_1: 189.16
  jsdom_environment_s_run_2: 172.52
  jsdom_import_s_run_1: 119.60
  jsdom_import_s_run_2: 113.41
  shared_run_min_before_stop: 21
  shared_failing_files_before_stop: 115
  shared_failing_tests_before_stop: 1833
  shared_tests_at_wait_ceiling: 153
  shared_failing_files_without_risk_pattern: 46
  jsdom_files_with_risk_pattern: 413
  jsdom_files_with_module_mock: 314
  rust_builds_measured: 0
verdict: rejected
links:
  - docs/experiments/2026-12-20-verification-contention-on-one-mac.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 11.50
  load_avg_1m_max: 14.45
  concurrent_agent_sessions: 2
  worktrees: 6
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "implementer: opus high; lead: opus unrecorded"
  ci_runner: none
  base_commit: "509786e566bf957084b38886e77e8540209ea0c9"
---

# Sharing one jsdom window between test files broke at least 115 of 713 files

## In short

Each of our 713 interface test files started its own jsdom window, a simulated browser. We wanted to know whether
sharing one window per worker thread would save processor time. It broke the tests instead. In the one run we made,
115 files had failed when we stopped it after 21 minutes, while two normal runs took 151.32 s and 141.50 s and
passed every test.

We changed nothing, so every file kept its own window. Because the run was stopped, 115 is the least that fails, and
we do not know the full number.

## Why we asked

Several AI agents worked on this repository at once, all on one Mac, and each ran tests. The Mac's fans could be
heard.

One group of tests had become cheaper by sharing. The files that check our repository's own rules once each started
from a clean state. When we let them share one, they went from 128 s to 82 s of processor time. Vitest has one
setting for this, `isolate: false`. The interface tests looked like the next place to use it, since a simulated page
has to be set up for every one of their files.

We also wanted to know whether leaving debug information out of our Rust dependencies makes builds cheaper. We did
not get to it.

## How we tested

First we measured the normal setting. We ran 332 files of a smaller part of the code twice, and then all 713
interface test files twice, and kept the result of every test.

Then we set `isolate: false` for the interface tests alone and ran them all in one shuffled order. The plan was to
try up to three orders, compare each test with its normal result, and move the files that fail only when they share
to a list of their own. To be worth a second list of hundreds of files, sharing had to halve the time spent on
setting up windows.

Every timed run used four Vitest workers. Wall time and processor time come from `/usr/bin/time -p`, and the seconds
for each phase from the line Vitest prints at the end.

We also searched the text of the 713 files for habits that can leak from one file to the next, such as replacing a
module, writing a global or faking the clock. An existing check refused these in our test groups that share.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1, the Node.js® runtime v24.24.0 and
Vitest 4.1.12. Other sessions were working beside it. The load over one minute stood between 7.6 and 14.5 when the
runs started, and we did not sample it while they ran.

## What we found

Sharing failed before its savings could be measured. All 6,226 tests had passed in both normal runs. In the shared
run, 1,833 tests in 115 files had failed by the time we stopped it. Processor time is that of the whole command, and
the time for setting up windows is the sum over the four workers:

| Run of all 713 files | Wall time | Processor time | Setting up windows | Tests |
|---|---|---|---|---|
| Own window, run 1 | 151.32 s | 739.45 s | 189.16 s | all passed |
| Own window, run 2 | 141.50 s | 691.15 s | 172.52 s | all passed |
| Shared window, one order | stopped at 21 min | not measured | not measured | 1,833 tests in 115 of 713 files failed so far |

We stopped it because it was the largest load on a Mac whose fans were already loud, although it kept only about two
cores busy. Of the failed tests, 153 had waited out the full 15 s that our setup allowed a test to wait for
something to appear. Such waits probably made the run slow, but we did not check whether they explain all of it.

### Why files break each other

Take a test file that replaces a module with a fake one through `vi.mock`. Normally Vitest puts the real module back
before the next file. Its source, in version 4.1.12, does so only when files are isolated. With `isolate: false` the
fake stays, and every later file in that thread gets it. 314 of the 713 files replace a module.

413 files show at least one of the habits we searched for, but 46 of the 115 failed files show none. We take it that
something an earlier file left behind broke those. That is an inference, because we did not trace them.

### What sharing could have saved

Setting up windows is the largest item in Vitest's own breakdown of a normal run, at 172 to 189 s summed over the
workers. Loading modules comes next with 113 to 120 s.

Suppose that all 300 files without a risky habit could share. This run does not show that they can. The other 413
would still need a window each, so the setup could fall by about 42% at most, which is less than the half we wanted.

## What we changed

Nothing. The interface tests stayed isolated. Our Rust development builds stayed as they were too. For debugging
they already kept only the line numbers, and we did not measure what leaving those out of the dependencies would
save.

The next idea was a lighter simulated page with every file still isolated, which would avoid the leaks. It needs a
new dependency and a comparison of every interface test, and we had not tried it when this was written.

## What this does not show

- Only one shared order ran, and it did not finish. We never compared it with the normal runs test by test.
- The 42% is arithmetic on the number of files. We measured no mixed setup.
- The load changed between runs. The two runs of the smaller part differ by 6 s, and load may be the reason, but we
  did not sample it during the runs.
- We timed no Rust build, so that question is open.

## Details

The two runs of the 332 files under `src/shared/lib` and `src/entities`, which hold every kind of test:

| Run | Wall time | Processor time | Setting up windows | Loading modules |
|---|---|---|---|---|
| 1 | 22.78 s | 88.63 s | 40.92 s | 8.56 s |
| 2 | 16.41 s | 73.70 s | 30.23 s | 5.67 s |

Loading modules took 119.60 s and 113.41 s in the two normal runs of all 713 files. The shared run used the shuffle
seed 1.

The text search looked for a replaced module, a stubbed global, a spy, a written environment variable, a written
global and a faked clock.

## Sources

- The output of the four normal runs with Vitest's timing line and a JSON report of every test, and the log of the
  stopped run. They are not public.
- `vitest.config.ts` at the commit measured, for the test groups and the 128 s and 82 s; `vitest.setup.ts`, for the
  15 s; and the worker code of Vitest 4.1.12.
- [The cost of full checks on the same Mac](2026-12-20-verification-contention-on-one-mac.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that load made two runs differ by 6 s, and that earlier test files broke 46 files. Neither was measured. Both are inferences.
