---
title: "The app's tests halved; the day's total is unmeasured"
doc_type: experiment
status: historical
area: gate
id: 2026-12-25-what-the-second-day-of-cutting-found
date: 2026-12-25
subjects:
  - checks:changed
  - rust:test
  - mcp:differential
  - knip
method: trial
metrics:
  ci_machine_h_window_before: 159.2
  ci_machine_h_window_night: 33.2
  ci_machine_h_window_day: 7.8
  merges_to_main_before: 30
  merges_to_main_night: 49
  merges_to_main_day: 15
  prs_merged_before: 67
  prs_merged_night: 49
  prs_merged_day: 15
  ci_machine_h_per_merge_before: 5.31
  ci_machine_h_per_merge_night: 0.68
  ci_machine_h_per_merge_day: 0.52
  ci_machine_h_per_pr_before: 2.38
  ci_machine_h_per_pr_night: 0.68
  ci_machine_h_per_pr_day: 0.52
  ci_jobs_never_started: 43
  test_programs_linked: 26
  test_programs_link_s: 3.3
  app_pass_reusable_merges_before: 0
  app_pass_reusable_merges_after: 67
  app_pass_merges_judged: 150
  app_rust_tests_s_before: 206
  app_rust_tests_s_after: 107
  other_rust_tests_s_before: 166
  other_rust_tests_s_after: 101
  mcp_comparison_s_before: 70
  mcp_comparison_s_after: 28
  knip_s_before_min: 21.9
  knip_s_before_max: 39.3
  knip_s_after_max: 9.6
  catalogue_repeat_s_per_run_est: 17
  program_weighed_runs: 16
  program_weighed_s_mean: 96
  leftover_files_per_run: 113000
  disk_files_m_before: 12.6
  disk_files_m_after: 10.0
  local_runs: 113
  local_runs_red: 42
  local_check_min: 791
  local_app_rust_test_min: 178
  local_window_h: 13.0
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
  models: "lead: claude-opus-5-6 unrecorded; code-reviewer: claude-opus-5-6 unrecorded"
  ci_runner: "GitHub-hosted ubuntu-latest, windows-2022, macos-15"
  base_commit: "e19b348a32a9d10f495d585dc1edd384113f0c96"
verdict: inconclusive
links:
  - "PR #5219"
  - "PR #5226"
  - "PR #5229"
  - docs/improvements/checks/a-crate-reruns-for-the-files-it-reads.md
  - docs/improvements/checks/waiting-tests-run-twelve-at-once.md
  - docs/improvements/checks/the-answers-are-compared-without-copying-every-file.md
  - docs/improvements/checks/the-unused-code-check-runs-its-six-parts-at-once.md
  - docs/improvements/checks/the-catalogue-is-checked-once-in-a-local-run.md
  - docs/improvements/checks/the-program-is-weighed-when-its-dependencies-change.md
  - docs/experiments/2026-12-25-what-a-night-of-cutting-ci-taught.md
  - docs/experiments/2026-12-24-checks-and-landings-before-the-changes.md
---

# The app's tests halved; the day's total is unmeasured

## Question

What still makes this repository's checks slow, on GitHub and on the Mac where the agents work? On the
Mac, the app's 3,671 Rust tests now take 107 s, not 206, and three other checks lost waits or repeats.
**What all this saves together is not measured yet, so we give no total.** On GitHub a merged pull request
costs 0.52 machine hours, not 2.4, likely through changes made before this day.

## Why it mattered

The goal is 80 % less. [The night before](2026-12-25-what-a-night-of-cutting-ci-taught.md) dealt with
GitHub; this day turned to the Mac. An account about 7 January 2027 will compare with
[the figures from before](2026-12-24-checks-and-landings-before-the-changes.md).

## Method

One Mac, 25 December 2026 from about 09:00 Korean time, other sessions working (load 12 to 40).
**Measured** means timed or read from a record; **calculated** means worked out from past runs. Causes
are **shown** or **likely**.

## Results

**GitHub, machine hours for each merged pull request** (hours measured, UTC)

| Window | Hours | Pull requests merged | Hours each | Merges into `main` | Hours each |
|---|---|---|---|---|---|
| 23 Dec 20:48 to 24 Dec 08:10 | 159.2 | 67 | 2.4 | 30 | 5.3 |
| 24 Dec 15:00 to 25 Dec 00:00 | 33.2 | 49 | 0.68 | 49 | 0.68 |
| 25 Dec 00:00 to 03:25 | 7.8 | 15 | 0.52 | 15 | 0.52 |

That is about 78 % less for each pull request. For each merge into `main` it looks like 90 %, because in the
first window one merge often carried several pull requests. Likely, earlier changes brought the fall: this
day's are for the Mac. The last window is small, the kinds of change differ, and the first was not recounted
for jobs that never got a machine.

**What each change saved on the Mac**

| Change | Before | After | Kind | Cause |
|---|---|---|---|---|
| Keep the app's test result until a file it reads changes (#5219) | usable after 0 of 150 merges | 67 | calculated | Shown: undeclared reads made all 15,486 files count, and three tests tied it to the commit |
| Twelve waiting tests at once, not six (#5219) | app 206 s, other crates 166 | 107, 101 | measured, one run each | Shown: they mostly wait; the app's kept 3.1 cores busy, now 6.1 |
| Compare the MCP program's answers (#5226) | 70 s | 28 s | measured | Shown by a profile: 78 of 100 processor seconds went to files |
| Unused-code check, six parts at once (#5226) | 39.3 and 21.9 s | 9.5 and 9.6 | measured, two pairs | Shown: 26 s of processor time both ways |
| Check the operation catalogue once (#5226) | two parts ran twice in 47 runs | once | calculated, about 17 s a run | Shown: the same commands twice in one run |
| Weigh the MCP program only when its dependencies change (#5229, open at writing) | 96 s in 16 of 113 runs | none after a source edit | cost measured, saving calculated: 26 min | Shown: it never found a program over the limit |

**What piled up unseen.** Each run of the answer comparison left its folder in the temporary folder: 113,000
files in the one run we measured. Removing 51 such folders took the disk from 12.6 to 10.0 million files.
Other tests had left 34,157 small folders, 0.4 GB. No check looked there, so a run was green whatever it
left. The clean-up job waits a day and knew only two name patterns. The comparison now removes its
folder, but still no check fails when a test leaves one.

**Tried or weighed, then dropped**

| Idea | Figures | Why dropped |
|---|---|---|
| Rust checks beside the others | 4m42 and 4m10 in turn; 3m46 and 4m41 together | The ranges overlap, for some 250 more lines |
| No forced disk writes (`core.fsync=none`) in test repositories | 36 to 42 ms a commit, with and without | No difference |
| Twice the test threads on GitHub's Mac | 640 s, not 713; summed test time 2,126 to 3,773 s | Two timed tests failed; its three cores were already busy |
| Cheap checks first | First failure after 362 min in all, not 407, over 73 failed runs (calculated) | Too little |
| One test program for each crate | After an edit, 26 test programs were linked again in 3.3 s (measured, one run) | Not built: joining those 26 could save at most that |

**Wrong at first**

| Said | Right | What misled us |
|---|---|---|
| GitHub hours fell 90 % for each merge | 78 % for each pull request | Joined pull requests counted as one merge |
| This Mac spends about 37 % less | Withdrawn | The base held runs of an older way of testing |
| Rust checks beside the others save 43 % | 14 % calculated, no clear gain measured | One row's wait for the other was left out |
| 7 million leftover files, over half the disk | About 3 million, a quarter | The largest folder was multiplied |
| 68 of 150 merges keep the app's result | 67, and none when we said it | Three tests still tied it to the commit; a review found it |
| Machine hours of the later windows | 3.3 h less | 43 jobs that never got a machine were counted |

The 90 % had already been reported to the maintainer. Checking the figures for this post found it.

**What is still large.** The app's Rust tests took 178 of 791 check minutes, 22.5 %, in 113 recorded local runs
of all sessions. Their records date from 24 December 20:25 to 25 December 09:26 Korean time, 13.0 hours,
before this day's changes were merged. Of those runs 42 were red.

## What we changed

#5219 and #5226 are merged. A contract test now refuses a crate that reads a file nobody declared. Three
questions to carry on:

1. A stored result that is never used looks like a slow test. How often is it used?
2. Is the step computing or waiting? Compare processor time with the clock.
3. What does a green run leave behind?

## What it does not show

- **A total for the Mac.** The savings overlap and depend on what a change touches. Only recorded runs after
  the merges can tell.
- **Steady times.** One or two runs each, on one busy machine. In the recorded runs the app's test step took
  172 s in the median with no other run beside it, and 286 s with three or more.
- **That kept results are used.** The 67 comes from file lists, not from observed runs.
- **Safety over time.** Tests that measure time may fail with twelve at once; the test runner names each that
  passed only on a second try.
- **All local runs.** The 113 come from check output saved by 10:29 on 25 December. A wider and later search
  for this post found 178, likely some of them twice: the app's tests took 204 of 974 minutes (21 %), 56 red.
- **Linking in other crates.** The 3.3 s is one run on one Mac.
- **A neutral eye.** The agents that built this also measured it.

`pnpm test:contracts` turns red when the app's declared files no longer hold.

## Sources

Pull requests #5219, #5226 and #5229 and the six improvement records in `links`; GitHub's job records and merge
list; run 51705413147 for the threads on GitHub; the recorded local runs; the lead agent's notes of the day and
its link measurement of 25 December.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
