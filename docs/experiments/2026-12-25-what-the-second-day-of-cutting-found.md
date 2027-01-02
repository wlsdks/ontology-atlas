---
title: Our app's tests now take 107 s instead of 206, but the day's total saving is unmeasured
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

# Our app's tests now take 107 s instead of 206, but the day's total saving is unmeasured

## In short

We looked for what still makes the checks of this repository slow, on GitHub and on the Mac where our coding agents
work. On the Mac, the 3,671 Rust tests of our app now take 107 s instead of 206, because twice as many of them run at
once. Four other checks now take less time or run less often. We have not measured what all this saves together, so we
give no total.

On GitHub, a merged pull request costs 0.52 machine hours instead of 2.4. That fall likely comes from changes made
before this day. Most times are one or two runs on one busy Mac.

## Why we asked

Our goal is to spend 80% less on checks. [The night before](2026-12-25-what-a-night-of-cutting-ci-taught.md) had dealt
with the machines at GitHub. This day turned to the Mac on which the agents work.

## How we tested

We worked on one Mac on 25 December 2026, from about 09:00 Korean time. We timed the long steps, looked for the reason,
changed it, and timed again. **Measured** means timed or read from a record. **Calculated** means worked out from past
runs.

For GitHub we added up the hours of all jobs in three windows of time and divided them by the pull requests merged in
each. A later count, about 7 January 2027, will compare with
[the figures from before](2026-12-24-checks-and-landings-before-the-changes.md).

**Environment.** A Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, with Rust 1.100.1, Node.js® 24.16.0 and
pnpm 10.34.9. Other sessions worked on it, and the load average was 12 to 40. At GitHub the jobs ran on
`ubuntu-latest`, `windows-2022` and `macos-15`. The agents ran on `claude-opus-5-6`.

## What we found

### What each change saved on the Mac

Our data show the cause of each row. "Usable after" counts the merges, of the last 150, after which a stored test
result would still have been valid:

| Change | Before | After | Kind | Cause |
|---|---|---|---|---|
| Run twelve waiting tests at once, not six (#5219) | app 206 s, our other Rust packages 166 s | 107 s and 101 s | measured, one run each | They mostly wait. The tests of the app kept 3.1 cores busy, and now 6.1 |
| Keep the result of the app's tests until a file they read changes (#5219) | usable after 0 of 150 merges | after 67 | calculated | Some tests read files that nobody had declared, so a change to any of the 15,486 files discarded the result. Three tests also tied it to the commit |
| Compare the answers of our MCP program, which agents ask about the map, without copying every file (#5226) | 70 s | 28 s | measured | 78 of 100 processor seconds went to files, as a profile showed |
| Look for unused code in six parts at once (#5226) | 39.3 and 21.9 s | 9.5 and 9.6 s | measured, two pairs | It took 26 s of processor time both ways |
| Check the list of the app's operations once (#5226) | two parts ran twice in 47 runs | once | calculated, about 17 s a run | The same commands stood twice in one run |
| Check the size of the MCP program only when its dependencies change (#5229) | 96 s in 16 of 113 runs | none after an edit of the source | cost measured, saving calculated: 26 min | The check had never found a program over the limit |

Before this day's changes were merged, the app's tests had taken 178 of 791 minutes of checks, or 22.5%, in 113 local
runs of all sessions. Of those runs 42 were red.

### A green run had left thousands of files behind

Each run of the comparison of answers left its working folder in the temporary folder of the Mac. The one run that we
measured by itself left 113,000 files. When we removed 51 such folders, the disk went from 12.6 to 10.0 million files,
so on average they held fewer. Other tests had left 34,157 small folders with 0.4 GB.

No check looked there, so a run was green whatever it left. The clean-up job waits a day and knew only two patterns of
names. The comparison now removes its folder, but still no check fails when a test leaves one.

### On GitHub, a merged pull request costs about 78% less

"Hours each" divides the machine hours by the count in the column before it:

| Window (UTC) | Machine hours, measured | Pull requests merged | Hours each | Merges into `main` | Hours each |
|---|---|---|---|---|---|
| 23 Dec 20:48 to 24 Dec 08:10 | 159.2 | 67 | 2.4 | 30 | 5.3 |
| 24 Dec 15:00 to 25 Dec 00:00 | 33.2 | 49 | 0.68 | 49 | 0.68 |
| 25 Dec 00:00 to 03:25 | 7.8 | 15 | 0.52 | 15 | 0.52 |

For each merge into `main`, the fall looks like 90%. That is misleading, because in the first window one merge often
carried several pull requests.

Earlier changes likely brought the fall, since those of this day are for the Mac. The last window is small, and the
kinds of change differ between the windows. From the later windows we took out 43 jobs that never got a machine. We
did not recount the first window for such jobs, so its hours may be too high.

## What we changed

#5219, #5226 and #5229 are merged. A test now refuses a Rust package that reads a file nobody declared. We take three
questions with us:

1. A stored result that is never used looks like a slow test. How often is it used?
2. Is the step computing or waiting? Compare processor time with the clock.
3. What does a green run leave behind?

## What this does not show

- There is no total for the Mac. The savings overlap and depend on what a change touches, so only recorded runs after
  the merges can tell.
- The times are not steady. Each is one or two runs on one busy machine. In the recorded runs, the app's test step
  took 172 s in the median with no other run beside it, and 286 s with three or more.
- We have not seen the kept results used. The 67 comes from lists of files, not from observed runs.
- Tests that measure time may fail when twelve run at once. The test runner names each one that passed only on a second
  try.
- The 113 runs are not all local runs. They come from output saved by 10:29 on 25 December. A wider and later search
  found 178, likely some of them twice: there the app's tests took 204 of 974 minutes (21%), and 56 runs were red.
- The agents that built these changes also measured them.

`pnpm test:contracts` turns red when the files declared for the app no longer hold.

## Details

**Tried or weighed, then dropped**

| Idea | Figures | Why dropped |
|---|---|---|
| Rust checks beside the others | 4m42 and 4m10 in turn; 3m46 and 4m41 together | The ranges overlap, for some 250 more lines |
| No forced disk writes (`core.fsync=none`) in test repositories | 36 to 42 ms a commit, with and without | No difference |
| Twice the test threads on GitHub's Mac | 640 s, not 713; summed test time 2,126 to 3,773 s | Two timed tests failed, and its three cores were already busy |
| Cheap checks first | First failure after 362 min in all, not 407, over 73 failed runs (calculated) | Too little |
| One test program for each Rust package | After an edit, 26 test programs were linked again in 3.3 s (measured, one run on one Mac) | Not built: joining those 26 could save at most that |

**What we had said wrongly at first**

| Said | Right | What misled us |
|---|---|---|
| GitHub hours fell 90% for each merge | 78% for each pull request | Joined pull requests counted as one merge |
| This Mac spends about 37% less | Withdrawn | The base held runs of an older way of testing |
| Rust checks beside the others save 43% | 14% calculated, no clear gain measured | One row's wait for the other was left out |
| 7 million leftover files, over half the disk | About 3 million, a quarter | The largest folder was multiplied |
| 68 of 150 merges keep the app's result | 67, and none when we said it | Three tests still tied it to the commit, as a review found |
| The machine hours of the later windows, as first added up | 3.3 h less | 43 jobs that never got a machine were counted |

We had already reported the 90% to the maintainer. Checking the figures for this post found the error.

The 113 local runs were recorded from 24 December 20:25 to 25 December 09:26 Korean time, which is 13.0 hours.

## Sources

- Pull requests #5219, #5226 and #5229, and the six records of improvements that they added or changed.
- GitHub's job records and its list of merges. Run 51705413147, for the test threads on GitHub's Mac.
- The recorded local runs, and the notes of the agent that led the day, with its measurement of linking. They are not
  public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
