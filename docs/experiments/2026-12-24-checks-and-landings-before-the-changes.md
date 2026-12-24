---
title: "Before the changes: one Rust check run in ten took 58 min"
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-checks-and-landings-before-the-changes
date: 2026-12-24
subjects:
  - Checks
  - Windows x64 Beta Check
  - pr:land
  - checks:changed
  - pre-push hook
method: audit
metrics:
  window_days: 2.9
  ci_runs_read: 575
  ci_jobs_read: 5532
  ci_machine_h_linux: 92.4
  ci_machine_h_windows: 82.1
  ci_machine_h_macos: 27.0
  ci_wait_h_linux: 28.0
  ci_wait_h_windows: 5.9
  ci_wait_h_macos: 22.7
  ci_wait_min_p90_linux: 0.7
  ci_wait_min_p90_windows: 1.5
  ci_wait_min_p90_macos: 11.4
  ci_jobs_never_started_macos: 229
  ci_wait_h_never_started_macos: 73.4
  pr_runs_with_macos: 128
  pr_runs_lost_macos: 73
  pr_heads: 172
  pr_heads_failed: 42
  pr_heads_failed_pct: 24
  pr_heads_cancelled_only: 56
  pr_heads_green_timed: 33
  pr_head_green_min_median: 13.0
  pr_head_green_min_p90: 20.2
  pr_rust_runs_green: 68
  pr_rust_runs_green_rerun: 32
  pr_rust_run_green_min_median: 21.1
  pr_rust_run_green_min_p90: 57.7
  pr_checks_runs_green: 147
  pr_checks_run_green_min_median: 6.4
  pr_checks_run_green_min_p90: 10.2
  landings_merged: 50
  landings_not_merged: 32
  landing_min_median: 13.0
  landing_min_p90: 58.0
  landing_wait_h_train: 30.2
  landing_wait_h_ci: 7.9
  landing_wait_h_infrastructure_rerun: 7.0
  push_hooks: 105
  push_hook_s_median: 7
  push_hook_s_p90: 28
  local_runs: 250
  local_steps: 3940
  local_step_h: 43.0
  local_vitest_related_steps: 304
  local_vitest_related_h: 13.8
  local_vitest_related_failed: 22
  local_vitest_related_real_defects_est: 1
  local_rust_workspace_steps: 117
  local_rust_workspace_h: 11.3
  local_rust_workspace_failed: 11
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
  - "PR #4980"
  - "PR #4981"
  - "PR #5033"
  - docs/improvements/checks/macos-is-checked-hourly-on-main.md
  - docs/experiments/2026-12-24-why-checks-and-landings-took-so-long.md
---

# Before the changes: one Rust check run in ten took 58 min

## Question

What did checking and landing a change cost before we changed how both work? A green run of the Rust
checks took 21.1 minutes in the median and 57.7 or more in the slowest tenth, reruns included. Mac jobs
that never got a machine waited 73.4 hours in all; those that did used 27.0. The causes are in
[a second post](2026-12-24-why-checks-and-landings-took-so-long.md).

## Why it mattered

Several agent sessions on one computer share one set of CI machines. From 23 December 2026 we change
the checks step by step. This is the "before" that a later post, about 7 January 2027, compares with. It
tests no change, so its verdict is inconclusive.

## Method

- **CI:** every job of the check workflows created from 2026-12-21 00:00 to 2026-12-23 20:48 UTC, when
  the macOS change was merged: 575 runs, 5,532 jobs.
- **Landing command and push hook:** their own records, same period.
- **Local checks:** the output of 250 `pnpm checks:changed` runs on one Mac, 20 December to the morning
  of 24 December (Korean time). This period is longer, and ends after the CI one.

A rerun lists the jobs that did not run again a second time. We counted each once; otherwise Windows
shows 142.2 machine hours, not 82.1. A job without a machine or a step counts as never started. The
90th percentile is the value a tenth of the cases reach or exceed. The tools in the environment block
were read on 24 December. Load and the number of sessions were not recorded.

## Results

**CI machines**

| System | Hours used | Hours waited by jobs that ran | Wait, 90th percentile |
|---|---|---|---|
| Linux | 92.4 | 28.0 | 0.7 min |
| Windows | 82.1 | 5.9 | 1.5 min |
| macOS | 27.0 | 22.7 | 11.4 min |

Another 229 Mac jobs never started. Of 128 pull request runs with Mac jobs, 73 lost one at least once.

**What a pull request waits for**

| Measure | Cases | Median | 90th percentile |
|---|---|---|---|
| Rust checks, green, reruns included | 68 | 21.1 min | 57.7 min |
| Main checks, green, reruns included | 147 | 6.4 min | 10.2 min |
| First job to last, commits with no failed or cancelled job | 33 | 13.0 min | 20.2 min |
| Landing command, merged | 50 | 13.0 min | 58.0 min |
| Push hook | 105 | 7 s | 28 s |

The third row flatters: of 172 commits, 42 had a failed job (24 %) and 56 more a cancelled one. Of the
68 green Rust runs, 32 needed a rerun. Landings took 0.5 to 257.6 minutes; 32 more ended without a
merge. All landings together waited 30.2 hours for a shared test run, 7.9 for CI and 7.0 for reruns.

**Local checks**

| Step | Times | Hours | Failed |
|---|---|---|---|
| Unit tests a change can reach | 304 | 13.8 | 22 |
| Every Rust crate | 117 | 11.3 | 11 |
| All steps | 3,940 | 43.0 | 159 |

An engineer who read the 22 failures found one that was clearly a defect of the change. We take that
from the engineer's note. In at least four, every test had passed and an error outside a test failed
the step.

## What we changed

The macOS checks left pull requests (#4980), joined branches got a limit of four parts (#4981), and CI
keeps its helper programs (#5033). The raw data is saved, and we save it again at every stage: asked on
24 December, GitHub returned no run for any of the five days we tried from 5 to 18 December. January may
not be able to fetch these.

## What it does not show

- An effect. Nothing here ran after a change.
- A normal week. It is 2.9 days of heavy work by one maintainer's agents. 19 and 20 December are left out
  because the work differed: there the slowest tenth of Rust runs took 16.0 minutes.
- A clean start. The limit on joined branches and two smaller check changes were merged in the last five
  hours of the period.
- Why older runs are gone: unknown.
- One agreed count of lost Macs. #4980 counted 48 of 118 runs over a slightly different period; we count
  73 of 128. This post does not resolve the difference.
- Exact local totals. One Rust step of 14,543 s is left out as an outlier we did not explain. Two pairs of
  the 22 failures have equal times and may be one failure each. Hours are summed over steps that partly
  ran side by side, on a machine under unknown load.

## Sources

The raw CI jobs, landing records, push times and local check outputs, saved on 2026-12-24 outside the
repository with the script that reads them; the job lists of the cancelled runs, asked from GitHub the
same day; pull requests #4980, #4981 and #5033; the engineer's note on the 22 failures.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
