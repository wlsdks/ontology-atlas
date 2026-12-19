---
title: 26 merges without per-merge checks; verdict waits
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
  whole_tree_runs: 0
  failed_tests_missed_by_slice_check: 14
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
  - docs/specs/2026-12-19-weeds-lens.md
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

# 26 merges without per-merge checks; verdict waits

## Question

On a real feature, does merging each returned slice without a check per merge
(here called merge-only integration) keep integration cheap without letting
failures slip? Merging was cheap: 26 `git merge --no-ff` runs took a median
of 2 s (0 to 5 s), 51 s in all, with one conflict. Whether failures slipped is
not yet known, because the whole-tree run that closes the method has not
happened. The verdict is inconclusive until it does.

## Why it mattered

[The A/B trial](2026-12-20-test-each-merge-vs-test-once.md) found that
checking once at the end saved 23.8% of wall time against checking after
each merge, below its 30% bar, and planned live use on a current integration
as the next step. The workarounds lens, built as parallel slices, was that
integration.

## Method

The lead merged each slice `--no-ff` into the lens's integration branch as it
returned, and logged each merge: time (UTC), branch, head, seconds, conflicts,
checks and the 1-minute load. The log says `checks=none` on every line.

Between merges the lead ran only targeted checks. Each slice had already run
its own slice check before returning (`checks:changed --run --slice`). The
method ends with one whole-tree run through `integration:pr`, which today
keeps going past a failure (per the A/B trial).

The log starts after the contract slice's merge, which it does not record, so
the branch holds 27 merges against 26 logged lines.

Environment (full map in the frontmatter): Apple M5 Pro, 18 cores, 48 GB,
macOS 27.2.1, the Node.js® runtime v24.24.0, read on 2026-12-20 on the same
machine. The load figures are the log's readings at merge times, not a
continuous sample. Running sessions and worktrees were not recorded during
the run, and no agent's effort was recorded.

## Results

**Merges.** 26 merges of 10 branches between 17:33:59 and 19:48:09 UTC on
2026-12-19, about 2 h 14 min. Nine branches were lens slices and one a timer
cleanup; slices that returned with fixes merged again, one of them 5 times.

| Measure | Value |
|---|---|
| Merge seconds, median (range) | 2 (0–5) |
| Merge seconds, total | 51 |
| Conflicts | 1 of 26 merges |
| Checks per merge | 0 |
| 1-minute load at merge times, median (range) | about 14.7 (3.35–28.25) |

The one conflict was an import line in the fix-worktree module, resolved by
keeping both sides. The log records 0 s for that merge, so its resolution
time is not measured.

**Failures.** The failures that surfaced came from the slices' own checks or
from the lead's targeted runs. One shows what those miss: a timer-cleanup
commit broke a frame-loop unit test, 14 of 14 cases failing. That slice's own
check had stopped at an earlier failing lane, `source:language`, which failed
on another slice's file, so it never reached the frame-loop test. The lead's
facts do not say which later run found it.

**Whole-tree run.** Not yet run. So the method's final catch, and its cost in
wall and CPU seconds, have no figures here.

## What we changed

Nothing yet. The verdict waits for the whole-tree run; a later post records
its result.

## What it does not show

- **Whether merge-only integration lets failures slip.** Without the
  whole-tree run, no failure count can be compared with the A/B trial.
- **Total integration cost.** Merge seconds leave out the lead's targeted
  checks, the slices' own checks and conflict resolution, none of which were
  timed.
- **That only a whole-tree run catches a failure like the frame-loop one.**
  That is the lead's belief: a slice check that kept going would also have
  reached the test. Not measured.
- **One integration, one machine, shared load.** Load at merge times ranged
  from 3.35 to 28.25.
- **The lead built the procedure, ran the merges and judged the failures.**

## Sources

- The live merge log of the lens's integration: 26 lines (times, seconds,
  conflicts, checks, load); medians and totals computed from it.
- The integration branch's history: 27 merges, its base ee806f0571.
- The lead's facts: the conflict's resolution, the targeted checks, and the
  frame-loop failure and its cause.
- [The A/B trial](2026-12-20-test-each-merge-vs-test-once.md) for its result
  and what `integration:pr` runs.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.
