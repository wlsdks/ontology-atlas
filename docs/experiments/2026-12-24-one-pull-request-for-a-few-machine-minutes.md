---
title: Six changes to CI are in, and seven pull requests are too few to show what they save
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

# Six changes to CI are in, and seven pull requests are too few to show what they save

## In short

We changed our CI six times in one evening, so that checking a pull request costs a few machine minutes and lets no
faults through. Whether it worked is open. Before, each pushed version of a pull request took 71.1 machine minutes on
average, over 27 versions. A machine minute is one job running for one minute. The first seven that no longer waited
for Windows and macOS took 9.6 to 33.5. They are different work, and none was a small change under the final setup.

All six changes are in use, and no full day is measured yet. The price: a fault that only Windows or
macOS shows is now found up to four hours after its merge.

## Why we asked

In the 11.4 hours up to 08:10 UTC on 24 December, our checks used 159.2 hours of machines at GitHub. Many AI agents
work at once on the repository of our desktop app, Ontology Atlas, and every change they make is checked there. The
maintainer's target for such a day is 10 machine hours.

## How we tested

We merged six pull requests in one evening and read what each did to the cost. A machine minute is one job that runs
for one minute, and we added up the jobs that GitHub records for a commit. By a version we mean one pushed state of a
pull request.

The Rust checks on Windows and macOS, and the check of the app on Linux, now run apart from pull requests. We call one
such run a whole run.

The estimates below come from arithmetic over past runs. The measured figures are from that evening.

**Environment.** 24 December 2026, times Korean (UTC+9) unless marked. CI on GitHub-hosted Linux, Windows and macOS
machines. Locally a Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, with agents on `claude-opus-5-6`, whose
effort was not recorded. The local load was not recorded.

## What we found

### What each change was expected to save, and what we measured

Few of the estimates have a clean measurement beside them yet. The times in the first column say when each change was
merged:

| Change | Estimated | Measured |
|---|---|---|
| #5123, 20:22: no waiting line, each pull request lands on its own checks | 85 machine hours for such a day, not 159 | 12 pull requests opened and merged by 23:07, each in 9 to 78 min, median 17 |
| #5134, 21:03: cheaper Rust tests | 3,110 to 3,200 s for the tests on Windows, from 3,479 | 3,206 s, but two runs of `main` took 3,574 and 3,062 |
| #5143, 22:22: Windows, macOS and the app on Linux leave pull requests, for a whole run every four hours | 26.2 machine minutes a version, not 71.1 | one whole run took 69.5 machine minutes and was green |
| #5147, 22:51: eight slow test files made cheaper | none | the eight files together: from 188 to 83 s on GitHub, one run each |
| #5145, 23:00: only as many machines as the work needs | a median of 17.3 machine minutes a version, not 26.1 | 27.6 machine minutes, for a change that ran nearly every test |
| #5149, 23:07: the log of a landing names a test that failed once and then passed | none | none |

The records of that day had shown where the minutes went. Before #5123, waiting pull requests were tested together in
groups, and groups that were then thrown away had used 56.6 of the 159 hours. Windows, macOS and the app on Linux made
up 45 of the 71.1 minutes. And every machine spent 27 to 66 s on getting ready before it did any work.

### The seven versions after the change do not prove a saving

The table counts every job of the last version of each pull request:

| Last version of each pull request | Machine minutes |
|---|---|
| Before #5143, with Rust: #5134, #5136, #5137, #5139, #5140, #5141 | 49.4 to 117.1 |
| After it, with Rust: #5144, #5150 | 27.8 and 32.5 |
| Before it, without Windows jobs: #5120, #5126, #5130, #5138, #5142, #5146 | 8.7 to 13.1 |
| After it, without Rust: #5147, #5148, #5149 | 13.1, 28.5 and 9.6 |
| The two that changed the checks themselves: #5143, #5145 | 33.5 and 27.6 |

The versions with Rust look cheaper, but they are other pull requests. Small changes without Rust were cheap before,
so #5147 and #5149 show no gain. Only #5145 ran with the new number of machines. Versions that turned red come on top:
32.5 minutes for #5143 and 22.6 for #5145.

### With fewer machines, the wait was longer

This table counts less than the one above: only the main group of checks, `Checks`, in runs of nearly every test. The
wait is how long such a run took to finish:

| Runs of nearly every test | Machine minutes of `Checks` | Wait, minutes |
|---|---|---|
| Before #5145, four runs | 27.6 to 30.9 | 7.4 to 10.3 |
| With #5145, two runs | 25.4 and 22.0 | 11.7 and 12.5 |

The run with 25.4 belongs to the last version of #5145, which comes to 27.6 above with its other checks. The 27.6 in
this table is a different run, before the change. The run with 22.0 is the first one of
`main` with the new number of machines (51600001192). It was red, as the last row under "Details" says.

Jobs that share a machine slow each other down, and the times of the single jobs show it. One third of the tests took
208 s alone, 311 s beside the checks of style and text, and 375 s beside the checks of the server that agents connect
to. Our arithmetic had assumed little slowing.

### One idea missed too much

We also tried to run only the tests nearest to a change. Held against 14 past red runs, that would have missed 2. The
limit we had set beforehand was 1 in 10, so we dropped it.

## What we changed

All six changes are in use. A red whole run stops no merge, but a release needs a green one.

## What this does not show

- No full day is measured. The main session, the agent that hands out the work, estimates about 25 machine hours for
  one. That would still miss the target of 10 machine hours.
- We cannot say that it is safe. One whole run of `main`, green, is too few.
- The pull requests before and after are different work, and seven are not an average.
- No small change had run under the final setup.
- The tests as a whole may not be faster. With the eight files cheaper, the three parts of the test run took 814 s and
  not 709, because machines differ.
- The agents that built the changes also measured them.

`pnpm main:health` shows whether the newest whole run is red. The two decisions under "Sources" say when to go back.

## Details

What went wrong that evening. The record shows each cause unless the row says "probably":

| What | Cost | Cause |
|---|---|---|
| #5143 was red | about 13 min | A test needed `cargo`, which that machine lacked |
| #5145 was red | about 9 min | One test wrote to `/dev/stdout`, which Linux refused there, and another passed its limit of 30 s beside other checks |
| #5145 had three conflicts in 20 min | about 25 machine minutes | It changed 46 files, and there was no longer a waiting line to keep others out |
| The forecast for #5134 was wrong | none | The runs of `main` alone differ by 512 s, and the sure gain is about 90 s |
| `main` was red twice | three changes waited 12 to 24 min the first time | Windows dates a file slightly early, and one test made no allowance for it |
| `main` was red at 23:12, in its first run with the new number of machines | open when this was written | A test read the real clock. Probably the shared machine delayed it |

## Sources

- GitHub's jobs and logs, among them runs 51593981421, 51593862601, 51594983091, 51599705608, 51591720870,
  51600001192, 51595855937 and 51597790871.
- The pull requests named above.
- The main session's notes of 24 December, which are not public.
- Decisions `867b22f7-99e9-4d4d-bb6b-1c6650ada564` and `34fbac4d-2860-4006-9325-213bd5c25c01`.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-24, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
