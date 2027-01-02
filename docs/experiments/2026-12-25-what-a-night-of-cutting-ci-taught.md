---
title: Seven changes removed needless CI work, but no pull request is measurably cheaper yet
doc_type: experiment
status: historical
area: gate
id: 2026-12-25-what-a-night-of-cutting-ci-taught
date: 2026-12-25
subjects:
  - Checks
  - Rust Checks
  - tests:repeat-changed
method: trial
metrics:
  prs_merged: 9
  pr_heads_before_the_day: 81
  pr_head_machine_min_before_the_day_mean: 78.2
  pr_heads_before: 9
  pr_head_machine_min_before_mean: 12.9
  pr_heads_during: 50
  pr_head_machine_min_during_mean: 12.8
  pr_head_machine_min_target_all_in: 4.6
  round_final_heads_machine_min: 80.9
  crates_total: 52
  crates_selected_mean_before: 22.8
  crates_selected_mean_after: 7.3
  crates_selected_example_before: 42
  crates_selected_example_after: 38
  cache_entry_gb_first: 1.47
  cache_entry_gb_last: 3.64
  cache_store_gb: 10.28
  index_commits_36h: 166
  near_tests_file_s_before_est: 5419
  near_tests_file_s_after_est: 3953
  near_tests_past_faults: 21
  near_tests_past_faults_missed: 0
  repeat_step_machine_min: 57
  repeat_step_runs: 73
  repeat_step_only_red_runs: 6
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
  base_commit: "32ae0f1fd8244c4e6f92463034c8ba5d114c8312"
verdict: inconclusive
links:
  - "PR #5187"
  - "PR #5188"
  - "PR #5191"
  - "PR #5192"
  - "PR #5193"
  - "PR #5195"
  - "PR #5199"
  - "PR #5200"
  - "PR #5201"
  - docs/improvements/checks/a-map-is-laid-out-once-a-test-file.md
  - docs/improvements/checks/a-pull-request-runs-the-tests-near-it.md
  - docs/improvements/checks/the-structure-tests-are-kept-as-programs.md
  - docs/improvements/checks/a-pull-request-compiles-the-crates-it-changed.md
  - docs/improvements/checks/two-build-caches-cost-more-than-they-gave.md
  - docs/improvements/checks/a-comment-is-no-dependency.md
  - docs/improvements/checks/a-changed-test-gives-one-answer-three-times.md
  - docs/improvements/ways-of-working/a-list-that-can-be-made-is-not-kept.md
  - docs/experiments/2026-12-24-one-pull-request-for-a-few-machine-minutes.md
---

# Seven changes removed needless CI work, but no pull request is measurably cheaper yet

## In short

We looked for where the machine time of a pull request goes on GitHub, to take away the part that proves nothing. In
one night we merged nine changes: seven removed such work, and two repaired faults we met on the way. We cannot show a
saving yet. One version of a pull request took 12.9 machine minutes on average some hours before the first of them
merged, and 12.9 while the last one did, with nine versions measured each time.

Most of what we removed was not slow. Nobody needed it, or it had piled up. Too few pull requests have run since to
judge the effect.

## Why we asked

Every pull request to this repository starts checks on rented machines. Our target is 4.6 machine minutes for each
version of a pull request, the checks of `main` included. That is 80% less than the 22.9 that we had worked out for
one hour of 24 December.

## How we tested

We looked for work whose result nobody used, changed it, and compared. The changes merged from 18:58 to 20:07 UTC on
24 December 2026.

A machine minute is one job that runs for one minute, taken from GitHub's records. A version is one pushed state of a
pull request. The figures below are of three kinds. **Measured** means seen on GitHub, unless a Mac is named.
**Counted** means that we asked our own rule or history directly. **Calculated** means arithmetic on past runs.

**Environment.** GitHub's hosted machines `ubuntu-latest`, `windows-2022` and `macos-15`. The times on a Mac come from
one busy Apple M5 Pro (18 cores, 64 GB) with macOS 27.3, Rust 1.100.1, Node.js® 24.16.0 and pnpm 10.34.9. The agents
ran on `claude-opus-5-6`. The load of the Mac was not recorded.

## What we found

### The mean has not moved

The target of 4.6 is not met. The mean is still 12.9, and that leaves out the checks of `main`, which the target
includes. The large fall came before this night:

| Runs started (UTC) | Versions | Machine minutes a version, mean |
|---|---|---|
| 22 December to noon on 24 December | 81 | 78.2 |
| 24 December, 14:19 to 15:21 | 9 | 12.9 |
| 24 December, 17:00 to 19:28 | 41 | 12.8 |
| 24 December, 19:28 to 20:15 | 9, four of them ours | 12.9 |

The separate security scan is left out of every row. The first row covers five windows, whose means lie between 69 and
115. The pull requests differ in size, so the last three rows show neither a gain nor that there is none.

Most of the large fall is the Rust jobs on Windows and macOS, which left pull requests that day. An earlier count gave
them 45 of 71 minutes a version. They run on `main` instead, so part of that work moved and did not end.

The nine changes cost machine time themselves: 80.9 minutes for their final versions.

### What nobody needed, or had piled up

Our data show the cause in each row. The last column says how we know the effect, in the three kinds named above:

| What we found | Cause | Effect of the change |
|---|---|---|
| A change to one Rust package (a crate) selected 22.8 of 52 for testing, on average | A comment that named a folder counted as a dependency. What only tests need spread to everything above | Counted: 7.3. Calculated: 65 s of tests, not 129, for each merge with Rust (#5201) |
| One cache entry grew from 1.47 to 3.64 GB in ten days, and the store that GitHub keeps for all our caches was over its 10 GB | Each new build setting left the old libraries inside | Two caches dropped. Calculated: about 8 machine minutes less over four runs (#5200) |
| 38 of our crates compiled again, in 99 s for one pull request and 131 s for another | The cache leaves our own crates out, and a checkout dates every file as new | On one Mac, after a change to one crate: 11 s instead of 56, and for another crate 11 s instead of 65. For a crate that most others use: 55 s instead of 78 (#5199) |
| 166 commits in 36 hours changed one generated list | Every improvement added a line to it | The list is gone, and a command prints it (#5192) |
| Tests that reach the changed file only through several other files ran each time | Many screens share one file | Calculated: 3,953 s of tests, not 5,419, over eight pull requests (#5188) |
| Tests that only read our Rust source files were compiled each time | They stood beside the code | On one Mac: 9 s of processor time, not 80 (#5193) |
| The tests of the map asked 820 of 2,326 layout questions twice | No answer was kept | Measured on a Mac: 1,506 program starts instead of 2,326. Calculated: 36 of 1,605 s less (#5187) |

### Two small faults had made one large one

The first row shows how such work comes about. When we only ignored comments, a change selected 7.8 crates on average
instead of 22.8. When we repaired only the rule about tests, it selected 7.9. Together the two faults had closed a
loop, and a change to any of 28 crates selected at least 39.

The pull request that led us there gained less. It had selected 42 crates and still selects 38, because 35 crates do
use the one it changed. What it no longer runs are the slowest tests, those of the map's layout.

## What we changed

All nine changes are merged. This night suggests three questions for any check:

1. Which input made this run, and can that input change the result?
2. What does this store keep that nothing uses?
3. Is this figure compared with one that counts the same things?

## What this does not show

- It shows no saving on ordinary pull requests. We have not seen #5199 or #5201 at work on one. `main` saved the first
  compiled crates, 76 MB, at 20:12 UTC, and no pull request had used them yet.
- The rule that leaves out those distant tests (#5188) may miss a fault. It missed none of 21 past ones, which still
  allows about one in seven. `pnpm main:health` shows a red `main`. We accept two such faults in 14 days, and a third
  ends the rule.
- The times from the Mac come from one busy machine, and #5193 was run once.
- We do not know what the full store had cost other runs. `gh cache list` shows whether the entries grow again.
- The agents that built these changes also measured them.

## Details

**Figures we had to take back**

- We had compared 22.9 with 12.9 machine minutes. That was wrong, because the 22.9 also held the checks of `main` and
  the security scan.
- The rule about distant tests saves 27%, not the 56% we first noted. The first sum had left out tests that show a
  changed text.
- We had noted that a third of the tests are started by imports of types alone. They are not. Our reader had missed
  some data files, and the planned and the executed tests agree.
- ARM machines are not a third faster. Three runs each gave 34%, and six gave 22%. Likely, two of the first three had
  a faster chip.

**Ideas dropped after measuring**

- Keeping the results of passed tests between versions would save 21 of 275 minutes, because shared files change too
  often.
- Keeping compiled crates for the job that tests Rust would not spare it the crates it tests, about half of them.
- Building helper programs on `main` after each merge: our two estimates of the gain disagree.

**A step we kept.** One step runs each changed test three times. It took 57 machine minutes over 73 runs. Our note said
that in 8 runs nothing else had failed, and it counted 5 faults. The logs say 6 runs, since in two of them another
machine was red as well. Of the 5 faults, two were unsteady tests and one was a steady fault. One was the time limit
of the step itself, and one had been found by the ordinary tests too. We keep the step, on thinner evidence than we
had thought.

**What went wrong that night.** `main` was red for 19 minutes on a test that fails by chance. The test was right: the
button that replaces a text for good kept the focus that was meant for Cancel (#5195). And a script stood broken on
`main`, because it names a module as text, which no import shows (#5191).

## Sources

- The nine pull requests: #5187, #5188, #5191, #5192, #5193, #5195, #5199, #5200 and #5201.
- GitHub's job records, read again for the first version of this post at 20:20 UTC, the logs of the eight red runs,
  and run 51658822371 of `main`.
- The rule that selects crates, before and after #5201, run on the merged code. Its author had counted 7.1 on the
  branch.
- The notes and scripts of the agent that led the night. They are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

The maintainer did not review the first version before it was committed.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
