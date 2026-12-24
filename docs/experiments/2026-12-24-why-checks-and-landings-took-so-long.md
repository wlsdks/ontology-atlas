---
title: "Why checks took so long: waiting for a Mac"
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-why-checks-and-landings-took-so-long
date: 2026-12-24
subjects:
  - Windows x64 Beta Check
  - pr:land
  - checks:changed
method: audit
metrics:
  window_days: 2.9
  pr_rust_runs_green: 68
  pr_rust_runs_lost_macos: 32
  pr_rust_run_green_min_median: 21.1
  pr_rust_run_green_min_p90: 57.7
  pr_rust_run_without_macos_min_median: 11.4
  pr_rust_run_without_macos_min_p90: 14.5
  slow_rust_runs: 7
  slow_rust_runs_lost_macos: 7
  slow_rust_run_wait_macos_min_mean: 47.2
  ci_jobs_never_started_macos: 229
  ci_jobs_never_started_capacity_notice: 224
  macos_jobs_running_while_waiting_max: 4
  jobs_running_max: 20
  hours_at_job_limit: 0.3
  ci_machine_h_joined_runs: 94.8
  ci_machine_h_own_runs: 82.7
  joined_requests_closed_unmerged: 38
  runs_after_joined_request_closed: 36
  ci_machine_h_after_joined_request_closed: 7.5
  windows_part_s_median: 521
  windows_part_compile_s_median: 211
  windows_part_test_s_median: 130
  slow_landings: 5
  slow_landing_min_mean: 137.2
  slow_landing_wait_train_min_mean: 103.6
  trains: 75
  trains_lost_macos: 43
  train_min_median_lost_macos: 51.0
  train_min_median_no_loss: 13.0
  pr_heads_failed: 42
  pr_heads_failed_steady: 17
  pr_heads_failed_outside_change: 9
  pr_heads_failed_unsteady: 5
  pr_heads_failed_unknown: 11
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: none
  ci_runner: "GitHub-hosted ubuntu-latest, windows-2022, macos-15"
  base_commit: "c46e75eebb05909e8354db927f70138d67b37d70"
verdict: inconclusive
links:
  - docs/experiments/2026-12-24-checks-and-landings-before-the-changes.md
  - "PR #4980"
  - "PR #4988"
  - "PR #5009"
  - https://docs.github.com/en/actions/reference/limits
---

# Why checks took so long: waiting for a Mac

## Question

Our [figures before the changes](2026-12-24-checks-and-landings-before-the-changes.md) say how long
checks and landings took. Why? In the slowest tenth of the Rust checks, 47.2 of 71.5 minutes went into
waiting for a Mac. GitHub's own notice on those jobs names its capacity.

## Why it mattered

A change helps only if it acts on the cause. **Shown** means the data separates a cause from others,
**likely** that others are not excluded, **unknown** that we cannot tell.

## Method

Same jobs and period as the first post: 2026-12-21 00:00 to 12-23 20:48 UTC. We gave every moment
of the 68 green Rust runs one state, and read GitHub's messages on all lost Mac jobs and the logs of all
74 failed jobs. The median group is the eight runs nearest the median.

## Results

**Where the time went in a Rust run** (mean minutes)

| State | Median group (8) | Slowest tenth (7) |
|---|---|---|
| Linux or Windows jobs run | 12.3 | 10.5 |
| Only Mac jobs run | 7.4 | 12.3 |
| Only waiting, for a Mac | 0.6 | 47.2 |
| Other waiting, and gaps before a rerun | 0.6 | 1.4 |
| Whole run | 20.8 | 71.5 |

- **Slowest tenth: lost Macs. Shown.** All seven lost at least one; 32 of the 68 did. The same 68 runs
  without their Mac jobs end after 11.4 minutes (median) and 14.5 (90th percentile), not 21.1 and 57.7.
- **Median run: the checks themselves. Shown.**

**Why no Mac came: capacity, by GitHub's own notice. Shown.** Of 229 Mac jobs that never started, 224
carry that notice. The limit on Mac
jobs at once, five on the free plan, is excluded: at most four of ours ran while these waited. What lay behind it is
unknown.

**Twenty jobs at once: seldom reached. Shown.** That is the documented limit of that plan. We never ran
more, and stood at 20 for 0.3 of 68.8 hours, so it did not make this period slow. On a fuller day it can.
Runs of joined pull requests used 94.8 machine hours, the pull requests' own runs 82.7. After joined
requests were closed unmerged, 36 of their runs went on for 7.5 machine hours.

**A Windows part takes 521 s (median of 198): compiling. Shown.** Compiling takes 211 s, running the
tests 130, fetching the stored build 45 and a helper program 34. The rest is setup.

**Landings: the shared test run ("train"). Shown.** The ten landings around the median spent 10.1 of
11.6 minutes waiting for CI or a train. The five slowest took 137.2 minutes on average, 103.6 of them
waiting for trains. For 65 % of their time no active train had anything but Mac jobs left. Trains
that lost a Mac took 51.0 minutes (median of 43), the others 13.0 (32). Nine trains were active during
the longest landing, 257.6 minutes; all nine lost a Mac.

**The 42 commits with a failed job**

| What the logs show | Commits | Word |
|---|---|---|
| Steady fault: failed again on this or another commit of the branch, or a compiler or list check named the code | 17 | Not chance: shown. Caused by the change: likely |
| A check that judged something else: an outside version list, or a wrong date rule | 9 | Shown; both rules are repaired (#4988) |
| Unsteady test or a missing file of the run | 5 | Shown for two (passed again; #5009), likely for three |
| Failed once, nothing to compare with | 11 | Unknown |

None is a lost machine: such a job ends as cancelled, not failed.

**Local checks: why 43.0 hours**

| Cause | What we see | Word |
|---|---|---|
| Wide selection | A unit test step ran 303 test files (median); 7 import the changed files directly. Replayed: 35.7 hours of test time against 3.4 | Shown for test time |
| Repeats | The same two commands, every Rust crate and its lint, ran 117 and 139 times: 13.6 hours. Of 56 branches the outputs name, 32 were checked more than once | Likely; who ran them, and how often nothing relevant had changed, is unknown |
| Load | Every Rust crate took 336 s alone and 392 s beside four or more other check runs | Likely; the ranges overlap |

## What we changed

Mac checks left pull requests (#4980), which acts on the largest shown cause. The hourly run on `main`
still waits for them.

## What it does not show

- Other weeks. The lost Macs fall on 22 and 23 December; 21 December had none.
- Which train a landing waited for. We took every train active during it.
- Which plan the account has.
- Our own rework of everything: the wide selection and the Windows compile and test seconds come from the
  engineer's tables.
- Every branch: 145 of 250 outputs name one.

## Sources

The raw data of the first post; GitHub's job lists, notices, logs and page on Actions limits, read on
2026-12-24; pull requests #4980, #4988 and #5009.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
