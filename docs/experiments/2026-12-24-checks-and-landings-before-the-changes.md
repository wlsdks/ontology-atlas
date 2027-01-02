---
title: One in ten successful runs of our Rust checks took 57.7 min or more, the median 21.1 min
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

# One in ten successful runs of our Rust checks took 57.7 min or more, the median 21.1 min

## In short

Several AI agents work on our code at once and share one set of CI machines. Before we changed how changes are checked
and merged, we measured what it costs. In 2.9 days, a successful run of the Rust checks took 21.1 minutes in the median
and 57.7 or more in the slowest tenth, reruns included. Jobs that never got a Mac waited 73.4 hours in all, while those
that got one used 27.0 hours.

These are the figures before the changes. A later post, about 7 January 2027, is to compare with them, so this one proves
nothing about any change. The period was short and full of work.

## Why we asked

AI agents write our desktop app, Ontology Atlas, in several sessions on one computer. A change is merged only after
its checks have passed, and all sessions wait for the same CI machines.

From 23 December 2026 we change these checks step by step. Without figures from before, we could not say later whether
it helped. Why the checks took so long is the subject of
[a second post](2026-12-24-why-checks-and-landings-took-so-long.md).

## How we tested

We tested no change, and read what was already recorded:

- **CI:** every job of the check workflows that was created from 2026-12-21 00:00 to 2026-12-23 20:48 UTC. At that moment
  the change was merged that took the macOS checks out of pull requests. This gave 575 runs with 5,532 jobs.
- **Merging and pushing:** the records of our merge command, which waits for the checks and then merges, and of the
  checks that run before a push. They cover the same period.
- **Local checks:** the output of 250 runs of `pnpm checks:changed` on one Mac. This command runs the checks that fit a
  change. The runs are from 20 December to the morning of 24 December, Korean time, so this period is longer and ends
  later.

When a run is repeated, GitHub lists the jobs that did not run again a second time. We counted each job once. Otherwise
Windows would show 142.2 hours and not 82.1. A job without a machine or a step counts as never started. The 90th
percentile is the value that a tenth of the cases reach or exceed.

**Environment.** CI ran on GitHub's own machines (`ubuntu-latest`, `windows-2022`, `macos-15`). The local checks ran on a Mac
with an Apple M5 Pro (18 cores, 64 GB), macOS 27.3. We read the versions of its tools on 24 December. Neither the load nor
the number of sessions was recorded.

## What we found

### Macs were the machines that were missing

A job for Linux or Windows rarely waited long. For a Mac, the slowest tenth of the jobs waited 11.4 minutes or more,
and that counts only the jobs that got one. Hours are added up over all jobs of the period:

| System | Hours used | Hours waited by jobs that ran | Wait, 90th percentile |
|---|---|---|---|
| Linux | 92.4 | 28.0 | 0.7 min |
| Windows | 82.1 | 5.9 | 1.5 min |
| macOS | 27.0 | 22.7 | 11.4 min |

Another 229 Mac jobs never started. Together they waited 73.4 hours. Of the 128 runs for pull requests that had Mac
jobs, 73 had at least one Mac job that never started.

### What a pull request waits for

The Rust checks and the merge command have a long tail. Their slowest tenth took 57.7 and 58.0 minutes or more.
"Cases" counts runs in the first two rows, then commits, merges and pushes:

| Measure | Cases | Median | 90th percentile |
|---|---|---|---|
| Rust checks, successful, reruns included | 68 | 21.1 min | 57.7 min |
| Main checks, successful, reruns included | 147 | 6.4 min | 10.2 min |
| First job to last, commits with no failed or cancelled job | 33 | 13.0 min | 20.2 min |
| Merge command, when it merged | 50 | 13.0 min | 58.0 min |
| Checks before a push | 105 | 7 s | 28 s |

The third row looks better than the truth. Of 172 commits, 42 had a failed job (24%), and 56 more had a cancelled one.
Of the rest, 33 are timed here. We did not record why the others are not. Of the 68 successful Rust runs, 32 needed a
rerun.

A merge took 0.5 to 257.6 minutes, and 32 more attempts ended without one. All uses of the merge command together
waited 30.2 hours for a test run that carries several changes at once, 7.9 hours for CI, and 7.0 hours for reruns.

### Local checks

Two kinds of steps made up more than half of the 43.0 hours on the Mac. "Times" counts how often a step ran in the 250
runs:

| Step | Times | Hours | Failed |
|---|---|---|---|
| Unit tests that a change can reach | 304 | 13.8 | 22 |
| Tests of every Rust package | 117 | 11.3 | 11 |
| All steps | 3,940 | 43.0 | 159 |

Somebody in the role of an engineer read the 22 failures of the unit tests and found one that was clearly a defect of
the change. We take this from a note, and did not record whether a person or an AI agent wrote it. In at least four of
the 22, every test had passed, and an error outside a test failed the step.

## What we changed

Among the first changes, the macOS checks left pull requests (#4980), a branch that joins several pieces of work may
hold at most four (#4981), and CI keeps the helper programs that it builds, and builds one again only when something
it is made from has changed (#5033).

We saved the raw data, and save it again at every stage. On 24 December we asked GitHub for the runs of five days
between 5 and 18 December, and it returned none. In January it may no longer have the ones used here.

## What this does not show

- Any effect. Nothing here ran after a change, so the post's verdict is "inconclusive".
- A normal week. These are 2.9 days of heavy work by the agents of one maintainer. We left out 19 and 20 December because
  the work was different. On those days the slowest tenth of the Rust runs took 16.0 minutes.
- A clean start. The limit on joined branches and two smaller changes to the checks were merged in the last five hours of
  the period.
- Why GitHub no longer has the older runs. We do not know.
- One agreed count of lost Macs. #4980 counted 48 of 118 runs over a slightly different period, and we count 73 of 128. We
  did not resolve the difference.
- Exact totals for the local checks. We left out one Rust step of 14,543 s that we could not explain. Two pairs among the
  22 failures have equal times and may be one failure each. The hours are summed over steps that partly ran side by side,
  on a machine under unknown load.

## Sources

- The raw CI jobs, the records of merges and pushes and the output of the local checks, saved on 2026-12-24 outside the
  repository with the script that reads them. They are not public.
- The job lists of the cancelled runs, which we asked GitHub for on the same day.
- Pull requests #4980, #4981 and #5033.
- The note on the 22 failures.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
