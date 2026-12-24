---
title: "Nine cuts to CI, no cheaper pull request yet"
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

# Nine cuts to CI, no cheaper pull request yet

## Question

Where do a pull request's machine minutes on GitHub go, and can we take away those that prove nothing?
Seven of nine pull requests merged in one night removed such work; two repaired faults met on the way.
**No saving of these nine can be shown yet.** One version of a pull request took 12.9 machine minutes in the
afternoon and 12.9 while the last of the nine merged, nine versions each. Too few have run since. What we learned is
where to look: most of what we removed was not slow work, but work nobody needed or that had piled up.

## Why it mattered

The target is 4.6 machine minutes for each version, `main`'s own checks included: 80 % less than the 22.9
we had worked out for one hour of 24 December.

## Method

One night, one repository, merges from 18:58 to 20:07 UTC on 24 December. A machine minute is one job
running for one minute, from GitHub's records. **Measured** means seen on GitHub unless a Mac is named;
**counted** means our rule or history was asked directly; **calculated** is arithmetic on past runs.
Causes are **shown** or **likely**.

## Results

**What was not needed, or had piled up**

| Found | Cause (shown) | Effect of the change |
|---|---|---|
| A change to one Rust crate selected 22.8 of 52 on average | A comment naming a folder counted as a dependency, and what only tests need spread to everything above | Counted: 7.3. Calculated: 65 s of tests, not 129, per Rust merge (#5201) |
| One cache entry grew from 1.47 to 3.64 GB in ten days; the store was over its 10 GB | Each new build setting left the old libraries inside | Two caches dropped. Calculated: about 8 machine minutes less over four runs (#5200) |
| 38 of our crates compiled again, 99 and 131 s | The cache leaves our own crates out, and a checkout dates every file as new | On one Mac: 11 s, not 56 and 65; 55, not 78, for a crate most others use (#5199) |
| 166 commits in 36 hours changed one generated list | Every improvement added a line | List removed; a command prints it (#5192) |
| Tests far from a change ran each time | Many screens share one file | Calculated: 3,953 s of tests, not 5,419, over eight pull requests (#5188) |
| Tests that only read our Rust sources compiled each time | They lived beside the code | On one Mac: 9 s of processor time, not 80 (#5193) |
| Map tests asked 820 of 2,326 layout questions twice | No answer was kept | Measured on a Mac: 1,506 starts. Calculated: 36 of 1,605 s (#5187) |

**Two small faults made one large one.** Ignoring comments alone brings the 22.8 crates to 7.8, the
test rule alone to 7.9. Together the faults closed a loop: a change to any of 28 crates selected at least
39. But the pull request that led us there still selects 38, not 42, because 35 crates do use the one it
changed. What it loses is the slowest tests, those of the map's layout.

**The large fall came before this night.** From 22 December to noon UTC on 24 December a version took 78.2
machine minutes on average (81 versions in five windows, whose means lie between 69 and 115). Since that
afternoon it takes 13. Most of it is the Windows and macOS Rust jobs, which left pull requests that day: an
earlier count gave them 45 of 71 minutes a version. They run on `main` instead, so part of the work moved
and did not end.

**Since then the mean has not moved.** Runs started from 14:19 to 15:21 UTC took 12.9 machine minutes a
version (9 versions), from 17:00 to 19:28 12.8 (41), and from 19:28 to 20:15 12.9 (9, four of them ours).
The separate security scan is left out of every one of these figures. Versions differ in size, so this shows neither a gain nor its absence.
An earlier note set 22.9 against 12.9. That was wrong: the 22.9 also held `main`'s checks and the scan. The
final versions of the nine cost 80.9 machine minutes themselves.

**Withdrawn**

- The test rule saves 27 %, not the 56 % first noted. The first sum left out tests that show a changed text.
- Imports of types alone do not start a third of the tests. Our reader had missed some data files; planned
  and executed tests agree.
- ARM machines are not a third faster. Three runs each gave 34 %, six gave 22 %. Likely: two
  of the first three had a faster chip.

**Dropped after measuring**

- Keeping passed tests between versions: 21 of 275 minutes, because shared files change too often.
- Keeping compiled crates for the Rust test job: it would still compile the crates it tests, about half.
- Building helper programs on `main` after each merge: our two estimates of the gain disagree.

**Examined and kept.** One step runs each changed test three times. It took 57 machine minutes over 73
runs. Our note said that in 8 runs nothing else failed, and counted 5 faults. The logs say 6 runs: in two,
another machine was red as well. Of the 5, two were unsteady tests and one a steady fault. One was the
step's own time limit, and one the ordinary tests had found too. It stays, on thinner evidence than we
thought.

**What went wrong.** `main` was red for 19 minutes on a test that fails by chance. The test was right: the
button that replaces a text for good kept the focus meant for Cancel (#5195). And a script stood broken on
`main`, because it names a module as text, which no import shows (#5191).

## What we changed

All nine are merged. The questions this night suggests for any check:

1. Which input made this run, and can that input change the result?
2. What does this store keep that nothing uses?
3. Is this figure compared with one that counts the same things?

## What it does not show

- **A saving on ordinary pull requests.** Neither #5199 nor #5201 has been seen on one. `main` saved the
  first compiled crates, 76 MB, at 20:12 UTC; no pull request had used them.
- **Safety.** The test rule missed none of 21 past faults, which still allows about one in seven.
  `pnpm main:health` shows a red `main`; two such faults in 14 days are accepted, a third ends the rule.
- **Steady figures.** Those from the Mac come from one busy machine; #5193 was run once.
- **What the full store cost others.** Not known. `gh cache list` shows whether entries grow again.
- **A neutral eye.** The agents that built this also measured it.

## Sources

The nine pull requests; the lead agent's notes and scripts of the night; GitHub's job records, read again
for this post at 20:20 UTC; the crate rule before and after #5201, run on the merged tree (its author
counted 7.1 on the branch); logs of the eight red runs; `main`'s run 51658822371.

Written with AI agents; not reviewed by the maintainer before it was committed.

Text CC BY 4.0; code MIT.
