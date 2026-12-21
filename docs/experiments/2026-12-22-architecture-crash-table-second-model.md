---
title: Crash table held 2,704 scenarios after review
doc_type: experiment
status: historical
area: product
id: 2026-12-22-architecture-crash-table-second-model
date: 2026-12-22
subjects:
  - architecture package joint J8
  - crash table, supervisor, counters, ledger and act log
  - code review findings 2, 6 and 7
  - principal-engineer
method: trial
metrics:
  scenarios: 2704
  violations: 0
  faults_planted: 6
  faults_caught: 6
  paused: 1881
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
  models: "principal-engineer: opus unrecorded; lead-architect: opus unrecorded"
  ci_runner: none
  base_commit: "d2ec0c2cd596a6bdd99b0acc9d67b35a807b2439"
verdict: fixed
links:
  - docs/experiments/2026-12-22-architecture-joint-proofs.md
  - docs/architecture/acts.md
  - docs/architecture/detail/crash-table.md
  - docs/architecture/quality-and-budgets.md
---

# Crash table held 2,704 scenarios after review

## Question

Does joint J8's crash table hold when the supervisor alone restarts, after a
reboot, and when an older counters file is put back? In a second model, yes: 0
of 2,704 scenarios broke it; all six planted faults broke it, in 56 to 766
scenarios each.

## Why it mattered

The [first run](2026-12-22-architecture-joint-proofs.md) passed 864 scenarios;
a code review found three cases it missed: a restarted supervisor took
an act waiting on a card as spent, so a spent id could start an agent (finding
2); after a reboot the table said "did not start" of an agent that may have run
(finding 6); an older counters file put back reset a run's limits (finding 7).

## Method

The first run's Rust sketch gained a fourth stop, the supervisor restarted in a
living app, where the door answers `InFlight` for a running act. A "will do" line from an earlier boot with no carrier
line now reads as unsettled and closed, the attempt spent. Step 1 raises a
keychain generation before writing the counters file; a mismatched file
pauses the run.

Enumeration: 13 by 13 crash points (run and recovery; 12 falls between the
keychain write and the file), four stops, ledger kept or deleted, counters kept
or restored: 2,704 scenarios per engine, three new plants beside the first
run's three. One run each, 2026-12-22. The sketch is not committed.

Environment: Apple M5 Pro, 18 cores, 48 GB, macOS 27.2.1, rustc 1.100.0,
`cargo build --offline`, defaults. Fields from `pnpm experiments:env` after
the run; load, sessions, worktrees unrecorded.

## Results

| Engine | Violating of 2,704 | What breaks |
|---|---|---|
| the design | 0 | nothing |
| Resend | 642 | one id runs twice (464) |
| NoReceiptForFinishedPair | 180 | a finished act taken as lost (184) |
| CounterFromLedger | 469 | a deleted ledger resets the limit (352 double runs) |
| QueryWithoutInFlight | 56, all supervisor restarts | a spent id runs (60); two agents alive at once (44): finding 2 |
| RebootIsDidNotStart | 169, all power cuts | "did not start" said of an agent that started: finding 6 |
| NoGeneration | 766 | a restored file resets the count; one id runs twice (608): finding 7 |

Bracketed counts are violation messages; a scenario can raise several.

The design pauses for the person in 1,881 scenarios:

| Cause | Scenarios |
|---|---|
| counters file restored (every such run) | 1,352 |
| crash between the generation and the file | 147 |
| ledger deleted | 256 |
| other: unsettled acts | 126 |

RebootIsDidNotStart pauses and starts as the design does: its fault changes
the answer, not what runs.

## What we changed

Three fixes, uncommitted on the branch at d2ec0c2cd5: the acts page, section 4
(the receipt query answers in-flight); the crash table, sections 2, 3, 3.1 and
4 (generation step, reboot answer, restored-file pause); budget Q54 for the
keychain write, proposed, not measured.

## What it does not show

- One run per engine, one machine, no variance; the builders judged the model.
- Real files and flushes: a flushed prefix stands in for them.
- The keychain's own durability: a returned write is taken as durable.
- The act log's trim and the resume path.

## Sources

- J8 proof notes and both models' run output.
- `pnpm experiments:env`, 2026-12-22; code review findings 2, 6 and 7.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
