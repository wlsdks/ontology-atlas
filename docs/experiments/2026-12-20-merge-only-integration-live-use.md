---
title: Merge-only integration: the end run caught 3 defects
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-merge-only-integration-live-use
date: 2026-12-20
subjects:
  - integration:add
  - integration:pr
  - checks:changed
method: trial
metrics:
  merges: 26
  slice_branches: 10
  merge_s_median: 2
  merge_s_max: 5
  merge_s_total: 51
  merge_conflicts: 1
  per_merge_checks: 0
  whole_tree_runs: 6
  whole_tree_wall_s: 905.92
  whole_tree_steps: 37
  whole_tree_failed_steps: 4
  whole_tree_wall_s_run_2: 1009.83
  whole_tree_steps_run_2: 39
  whole_tree_failed_steps_run_2: 0
  whole_tree_wall_s_run_3: 811.93
  whole_tree_failed_steps_run_3: 2
  whole_tree_wall_s_run_4: 911.2
  whole_tree_failed_steps_run_4: 2
  whole_tree_wall_s_run_5: 767.99
  whole_tree_failed_steps_run_5: 1
  whole_tree_wall_s_run_6: 2487.16
  whole_tree_failed_steps_run_6: 0
  whole_tree_real_defects: 3
  whole_tree_false_failures: 1
  unused_exports_found: 18
  windows_compile_errors: 26
  failed_tests_missed_by_slice_check: 14
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
  - docs/specs/2026-12-19-weeds-lens.md
  - https://github.com/wlsdks/ontology-atlas/pull/4772
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 17.69
  load_avg_1m_max: 28.25
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded; slices: opus unrecorded"
  ci_runner: none
  base_commit: "ee806f0571e78a33e6587d8f1a77887631640e1e"
---

# Merge-only integration: the end run caught 3 defects

## Question

On a real feature, does merging each returned slice without a check per merge
(here called merge-only integration) keep integration cheap without letting
failures slip? Merging was cheap: 26 `git merge --no-ff` runs took a median
of 2 s (0 to 5 s), 51 s in all, with one conflict. The first whole-tree run
failed 4 steps: 3 real cross-slice defects no slice check showed, and 1 false
failure. Five more runs followed as main moved; apart from one formatting
miss in a slice, every failure in runs 3–5 involved main.
Verdict: inconclusive: nothing was pre-registered, no arm checked per merge,
and the pull request has not landed.

## Why it mattered

[The A/B trial](2026-12-20-test-each-merge-vs-test-once.md) found checking
once at the end saved 23.8% of wall time, below its 30% bar, and planned live
use next. The workarounds lens, built as parallel slices, was that use.

## Method

The lead merged each returned slice `--no-ff` into the integration branch
and logged time (UTC), branch, head, seconds, conflicts, checks (`none` on
every line) and 1-minute load. Between merges the lead ran only targeted
checks; each slice had run its own slice check. Whole-tree runs went through
`integration:pr`, which keeps going past a failure.

Environment (full map in the frontmatter): Apple M5 Pro, 18 cores, 48 GB,
macOS 27.2.1, the Node.js® runtime v24.24.0. Sessions, worktrees and agent
effort were not recorded.

## Results

**Merges.** 26 logged merges of 10 branches (9 lens slices, 1 timer cleanup)
on 2026-12-19, 17:33 to 19:48 UTC; the first, contract merge was not logged.

| Measure | Value |
|---|---|
| Merge seconds, median (range) | 2 (0–5) |
| Merge seconds, total | 51 |
| Conflicts | 1 of 26 (an import line; both sides kept) |
| Checks per merge | 0 |
| 1-minute load at merge times, median (range) | about 14.7 (3.35–28.25) |

**Before the end,** a timer-cleanup commit broke a frame-loop unit test (14
of 14 cases), unseen by its slice check, which had stopped at an earlier
failing lane.

**Whole-tree runs.**

| Run | Wall s | Failed steps | Cause |
|---|---|---|---|
| 1 | 905.92 | 4 of 37 | 18 unused exports; app crate broken for Windows (26 errors); 2 end-to-end interactions of slices that passed alone; 1 false (MCP server rebuilding) |
| 2 | 1009.83 | 0 of 39 | |
| 3 | 811.93 | 2 of 39 | rule bytes 20,003 over a 20,000 limit (main × lens); an end-to-end wait helper already flaky on main (6 of 25 there alone) |
| 4 | 911.20 | 2 of 36 | a Windows-check path missing, caught by main's new test; rustfmt on the lens slice's own fix-session files. A rule-file conflict with main resolved by intent, bytes 19,999 |
| 5 | 767.99 | 1 of 36 | a test-only export that came from main about 1 h earlier |
| 6 | 2,487.16 | 0 of 36 | slowest: a newer main merged first changed every step's inputs, so nothing was skipped. The push then failed on a network reset; a rerun after newer main ran 16 steps and skipped 60 already passed |

The bug-fixer root-caused run 1's end-to-end failures in 22 min: two changes
that together hid a ranked row, and a camera overshoot of 20–25 frames from
the timer cleanup. Each fix has a test that fails when reverted.

## What we changed

The lead fixed every real failure on the integration branch; it became draft
PR #4772. The lead also tried a reviewer's one-line extra check, wrote a test
for it, found the test passed with the line removed (an existing check
already covered it) and dropped both: the "red when removed" test from
[the sandbox post](2026-12-20-sandbox-choke-point-and-class-table.md).

## What it does not show

- **What per-merge checks would have caught.** Slice checks leave out knip,
  the app crate's Windows lint and Playwright (per the A/B trial), so are
  believed to miss run 1's three defects; not measured.
- **Total cost:** targeted and slice checks, fixes and conflict resolution
  were not timed.
- **The frame-loop failure needed a whole-tree run:** the lead's belief; a
  slice check that kept going would also have reached it.
- **One integration, one machine, shared load; the lead built the procedure
  and judged the failures.**

## Sources

- The live merge log: 26 lines; medians and totals computed from it.
- The integration branch's history: 27 merges, base ee806f0571.
- The integration's results file, whole-tree runs 1–6, and the lead's facts
  on the conflict, the frame-loop failure, runs 3–6 and the dropped check.
- [The A/B trial](2026-12-20-test-each-merge-vs-test-once.md); PR #4772.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.
