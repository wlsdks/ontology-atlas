---
title: One Mac ran every whole-tree check; one run took 41.5 min
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-verification-contention-on-one-mac
date: 2026-12-20
subjects:
  - integration:pr
  - checks:changed
method: audit
metrics:
  whole_tree_runs_timed: 8
  whole_tree_min_low: 11.2
  whole_tree_min_high: 16.8
  whole_tree_min_loaded: 41.5
  whole_tree_s_run_7: 672
  whole_tree_s_run_8: 733
  e2e_step_s: 286.3
  e2e_step_share_pct: 37
  rust_test_step_s: 154.1
  vitest_related_step_s: 87.5
  mcp_differential_step_s: 73
  e2e_specs: 33
  e2e_specs_always_run: 22
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-merge-only-integration-live-use.md
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus unrecorded"
  ci_runner: none
  base_commit: none
---

# One Mac ran every whole-tree check; one run took 41.5 min

## Question

How much does running repository-wide checks on the developer's own Mac,
shared with other agent sessions, cost? Seven of eight timed whole-tree runs of
the lens integration took 11.2 to 16.8 min; one run, made while other
sessions loaded the machine, took 41.5 min, about 2.5 times the slowest of
the others. The owner reports sessions slowing 2 to 5 times; neither that
nor the load was measured, so the verdict is inconclusive.

## Why it mattered

Every repository-wide lane of `integration:pr` runs locally, on the same
machine where several sessions build, test and run agents at once. The
machine already has a heavy-command slot and a load gate, yet the owner sees
sessions slow down.

## Method

Each whole-tree run's log gives its wall time and, per step, a pass line
with seconds. Load was not sampled during any run, and how many other
sessions or worktrees ran checks at the time was not recorded.

## Results

| Run | Wall time | Load note |
|---|---|---|
| 1 | 905.92 s (15.1 min) | |
| 2 | 1009.83 s (16.8 min) | |
| 3 | 811.93 s (13.5 min) | |
| 4 | 911.20 s (15.2 min) | |
| 5 | 767.99 s (12.8 min) | |
| 6 | 2487.16 s (41.5 min) | other sessions' load; a newer main changed every step's inputs, so nothing was skipped |
| 7 | 672 s (11 min 12 s) | 60 kept passes saved about 1 min 53 s |
| 8 | 733 s (12 min 13 s) | 89 kept passes saved about 1 min 59 s |

Minutes are rounded to one decimal.

**Where the time goes** (run 5's log): the end-to-end step took 286.3 s,
37% of its 767.99 s; Rust tests 154.1 s; related unit tests 87.5 s; the MCP
differential 73.0 s. In runs 7 and 8, 22 of the 33 end-to-end specs ran as
time samples whatever changed: 20 from one shared list, 2 on their own.

Run 6 mixes two causes, a full rerun and machine load, so its 41.5 min does
not measure load alone.

## What we changed

Nothing yet. Hypothesis for the next test, not run: moving repository-wide
lanes to CI runners, which are isolated from local sessions, and keeping
local runs to changed-scope checks, makes integrations no slower end to end
and stops slowing other sessions. The next run records the 1-minute load
(`sysctl vm.loadavg`) and the number of other worktrees running checks, at
start and end. Following the lesson of
[the sandbox post](2026-12-20-sandbox-choke-point-and-class-table.md), its
criteria should be meaning, not a size target: every failure the local run
catches is still caught; wall time from last merge to a green result is not
worse; and other sessions' command times while it runs, measured, not
reported.

## What it does not show

- **Load was not measured,** nor were concurrent sessions: no slowdown is
  attributed to load with a number, and the owner's 2 to 5 times is a
  report, not a measurement.
- **One run's per-step breakdown;** step shares may differ between runs.
- **Runs differ in inputs:** each merged a different main, so their times
  are not repeated measurements of one tree.

## Sources

- The integration's results file (runs 1–6) and the whole-tree logs of
  runs 5, 7 and 8 (step times, sample count, wall times, kept passes).
- The lead's facts for the owner's report.
- [The merge-only integration post](2026-12-20-merge-only-integration-live-use.md)
  and [the A/B trial](2026-12-20-test-each-merge-vs-test-once.md).

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
