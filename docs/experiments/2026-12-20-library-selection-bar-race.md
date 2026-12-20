---
title: A late exit wiped the wiki's selection bar under load
doc_type: experiment
status: historical
area: product
id: 2026-12-20-library-selection-bar-race
date: 2026-12-20
subjects:
  - wiki selection bar
  - integration:pr
method: incident
metrics:
  failures_seen: 1
  repro_attempts_loaded: 24
  repro_failures: 0
  fix_lines_added: 3
  fix_lines_removed: 2
verdict: fixed
links:
  - commit 741e0d2110
  - docs/experiments/2026-12-20-verification-contention-on-one-mac.md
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
  base_commit: "06010a369e2c4a7b825d2ed7577725fc0be5aa88"
---

# A late exit wiped the wiki's selection bar under load

## Question

What failed when an end-to-end test of the wiki's selection bar went red in
whole-tree run 7, and is it fixed? A race: when one selection's bar finished
closing after a new selection had already placed its own bar, the closing
bar's exit cleared the new placement, leaving the page dimmed with no bar.
It failed once and could not be reproduced in 24 runs under load. It is
fixed by no longer clearing the placement on exit, a 5-line change.

## Why it mattered

Selecting text in the wiki raises a bar for asking about it. Losing the bar
while the page stays dimmed leaves a person with no visible way forward. The
failure showed only in a whole-tree run, on a machine shared with other
sessions.

## Method

The failure came from whole-tree run 7 of the lens integration. The lead
reran the scenario 24 times under machine load; none failed. The cause was
found by reading the code: the order of the closing bar's exit and the next
selection's placement, not by a reproduction.

## Results

**Timeline** (time zone +09:00, from the commit record):

- Whole-tree run 7 (11 min 12 s): 35 of 36 steps passed; the failure was
  an end-to-end test of the wiki's selection flow.
- 24 loaded reruns: 0 failures.
- 2026-12-20 16:48:39: commit 741e0d2110 lands the fix on the integration
  branch.

**Cause.** The closing bar's exit cleared the shared placement. A selection
made after the exit was committed, but before its effect ran, had already set
a new placement; the effect then wiped it. The next selection measures its
own placement, so clearing on exit protected nothing.

**Fix.** One component file, +3/−2 lines: the exit no longer clears the
placement.

| Measure | Value |
|---|---|
| Failures seen | 1 (run 7) |
| Loaded reproduction attempts | 24 |
| Reproduced | 0 |
| Fix size | 1 file, +3/−2 |

## What we changed

| Prevention step | State |
|---|---|
| Stop clearing the placement on exit | done, 741e0d2110 |
| A regression test that fails when the fix is reverted | not added: the fix commit touches no test |

## What it does not show

- **The cause is inferred from reading,** not reproduced: 0 of 24 reruns
  failed, so no test proves the fix.
- **One failure,** from one run on one machine under unrecorded load.
- **Whether load caused the ordering** is believed from the timing, not
  measured.

## Sources

- Commit 741e0d2110: the fix, its file and its cause as stated in the commit
  body.
- Whole-tree run 7's log (steps, wall time); the lead's facts on the 24
  loaded reruns.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
