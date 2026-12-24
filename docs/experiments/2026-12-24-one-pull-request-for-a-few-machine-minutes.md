---
title: "Cheaper checks: first figures, no verdict yet"
doc_type: experiment
status: historical
area: gate
id: 2026-12-24-one-pull-request-for-a-few-machine-minutes
date: 2026-12-24
subjects:
  - Checks
  - Rust Checks
  - pr:land
method: trial
metrics:
  window_hours: 11.4
  ci_machine_h_window: 159.2
  ci_machine_h_day_est: 25
  ci_machine_h_day_target: 10
  pr_heads_before: 27
  pr_head_machine_min_before_mean: 71.1
  pr_head_machine_min_without_systems_est: 26.2
  pr_heads_after: 7
  pr_head_machine_min_after_min: 9.6
  pr_head_machine_min_after_max: 33.5
  pr_head_machine_min_new_plan: 27.6
  whole_run_machine_min: 69.5
  prs_merged: 12
  opened_to_main_min_median: 17
  opened_to_main_min_max: 78
  main_red_runs: 3
  nearest_tests_past_red_runs: 14
  nearest_tests_missed: 2
  slow_test_files_s_before: 188
  slow_test_files_s_after: 83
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
  models: "lead: claude-opus-5-6 unrecorded; implementer: claude-opus-5-6 unrecorded"
  ci_runner: "GitHub-hosted ubuntu-latest, windows-2022, macos-15"
  base_commit: "39a97158c9a74a65d5be738ea9aa56ca066c16ba"
verdict: inconclusive
links:
  - "PR #5123"
  - "PR #5134"
  - "PR #5143"
  - "PR #5145"
  - "PR #5147"
  - "PR #5149"
  - docs/experiments/2026-12-24-why-checks-and-landings-took-so-long.md
---

# Cheaper checks: first figures, no verdict yet

## Question

Can one pull request cost a few machine minutes without letting faults through? **Undecided.** Before, one
version of a pull request took 71.1 machine minutes on average (27 versions). The first seven checked
without Windows and macOS took 9.6 to 33.5, but they are different work, and none was a small change
under the final plan.

## Why it mattered

In the 11.4 hours to 08:10 UTC on 24 December our checks used 159.2 machine hours. The target is 10.

## Method

One evening, one repository, six pull requests. A machine minute is one job running for one minute, summed
from GitHub's records of a commit. A **whole run** checks all Rust code on Windows and macOS, and the app on
Linux. Estimates replay past runs by arithmetic. Causes are **shown** or **likely**.

## Results

**What each step gave**

| Step, merged (Korean time) | Estimated | Measured |
|---|---|---|
| #5123, 20:22: no waiting line; each change lands on its own checks | 85 h, not 159, for such a day | 12 pull requests opened and merged by 23:07, in 9 to 78 min, median 17 |
| #5134, 21:03: cheaper Rust tests | 3,110 to 3,200 s on Windows, from 3,479 | 3,206 s, but two runs of `main` took 3,574 and 3,062 |
| #5143, 22:22: Windows, macOS and the app on Linux leave pull requests for a whole run every four hours | 26.2 min a version, not 71.1 | whole run: 69.5 min, green |
| #5147, 22:51: eight slow test files | none | 188 to 83 s on GitHub, one run each |
| #5145, 23:00: as few machines as the work needs | median 17.3 min, not 26.1 | 27.6 min, nearly every test planned |
| #5149, 23:07: the landing log names an unsteady test | none | none |

**Why each was taken away**

- The line: groups of changes tested together and then thrown away used 56.6 of the 159 hours.
- Windows, macOS and the app on Linux: 45 of the 71.1 minutes.
- Machines: each spent 27 to 66 s on preparation before any work.

**Machine minutes of the last version**

| Pull requests | Minutes |
|---|---|
| Before #5143, with Rust: #5134, #5136, #5137, #5139, #5140, #5141 | 49.4 to 117.1 |
| After it, with Rust: #5144, #5150 | 27.8, 32.5 |
| Before it, no Windows jobs: #5120, #5126, #5130, #5138, #5142, #5146 | 8.7 to 13.1 |
| After it, no Rust: #5147, #5148, #5149 | 13.1, 28.5, 9.6 |
| The two that changed the checks: #5143, #5145 | 33.5, 27.6 |

Only #5145 had the new machine plan. Small changes without Rust were already cheap, so #5147 and #5149
show no gain. Red versions cost extra: 32.5 minutes for #5143, 22.6 for #5145.

**Fewer machines, longer wait.** On runs of nearly every test, `Checks` alone took 27.6 to 30.9 machine
minutes on the old plan (four runs) and 25.4 and 22.0 on the new. The wait was 7.4 to 10.3 minutes on the
old plan, 11.7 and 12.5 on the new. Shown: a third of the tests took 208 s alone, 311 s beside the lint and text checks and 375 s
beside the checks of our agent server. The arithmetic had assumed little slowing.

**What went wrong**

| What | Cost | Cause |
|---|---|---|
| #5143 red | about 13 min | Shown: a test needed `cargo`, missing on that machine |
| #5145 red | about 9 min | Shown: a test wrote to `/dev/stdout`, which Linux refused there; another passed its 30 s limit beside other checks |
| #5145, three conflicts in 20 min | about 25 machine min | Shown: 46 changed files, and no line to keep others out |
| Forecast for #5134 | none | Shown: `main`'s own runs differ by 512 s; the sure gain is about 90 s |
| `main` red twice | three changes waited 12 to 24 min the first time | Shown: Windows dates a file slightly early, and one test had no allowance |
| `main` red at 23:12, first run on the new plan | open when written | Shown: a test read the real clock. Likely: the shared machine delayed it |

**Tried and dropped.** Running only the tests nearest to a change missed 2 of 14 past red runs. The limit,
set beforehand, was 1 in 10.

## What we changed

All six are in use. The price: a fault that shows only on Windows or macOS is found up to four hours after its
merge. A red whole run holds no merge, but a release needs a green one.

## What it does not show

- **A day.** About 25 machine hours is the lead agent's estimate, against the target of 10, until a full
  day is measured.
- **Safety.** One whole run of `main`, green, is too few.
- **The same work.** Before and after are different pull requests; seven are not an average.
- **A small change on the new plan.** None had run.
- **A shorter test run.** With the eight files cheaper, its three parts took 814 s, not 709: machines differ.
- **A neutral eye.** The agents that built this also measured it.

`pnpm main:health` shows a red whole run. The decisions below say when to go back.

## Sources

GitHub's jobs and logs, among them runs 51593981421, 51593862601, 51594983091, 51599705608, 51591720870,
51600001192, 51595855937 and 51597790871; the pull requests named; the lead agent's notes of 24 December;
decisions `867b22f7-99e9-4d4d-bb6b-1c6650ada564` and `34fbac4d-2860-4006-9325-213bd5c25c01`.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
