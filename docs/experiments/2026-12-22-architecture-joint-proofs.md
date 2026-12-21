---
title: Sixteen architecture joints held when built small
doc_type: experiment
status: historical
area: product
id: 2026-12-22-architecture-joint-proofs
date: 2026-12-22
subjects:
  - architecture package joints J1-J16
  - design checks DC1-DC3
  - ratchet R16 and budget Q38
  - principal-engineer
method: trial
metrics:
  joints_run: 16
  design_checks_run: 4
  sketches_committed: 0
  faults_planted: 25
  faults_caught: 25
  j6_stop_median_ms: 3.97
  j6_stop_max_ms: 5.92
  j8_scenarios: 864
  j8_violations: 0
  j11_drops: 14225
  j11_violations: 0
  j13_binding_tests_passed: 27
  dc2_cleanup_end_ms: 1529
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
  models: "principal-engineer: opus unrecorded"
  ci_runner: none
  base_commit: "25d3caa18347cf9149dc07470a4ba690a604cf79"
verdict: adopted
links:
  - docs/architecture/detail/joints.md
  - commit 206e5741a0
  - commit 25d3caa183
  - commit b6ae5aee50
---

# Sixteen architecture joints held when built small

## Question

Do the architecture package's sixteen joints and four design checks hold when
built small and run? All sixteen held in their sketches, and every planted
wrong version failed (25 of 25, this post's count).

## Why it mattered

A joint that holds only on paper fails later, in the slice that builds it.

## Method

The principal engineer agent built one sketch per id on 2026-12-21 and
2026-12-22, ran it, then ran a planted wrong version. J2, J3, J7 and J16 share
one six-crate workspace; J13 ran the repository's own tests at 25d3caa183.
Runs are single unless an entry gives a count. No sketch is committed; each
joint's row in the package names the slice test that replaces its sketch.

Environment, recorded by hand: machine fields from `pnpm experiments:env` on
2026-12-22, not during the runs; load was not sampled. Builds used
`CARGO_BUILD_JOBS=4` under `nice`, with the Tauri® framework 2.13.1 (mock
runtime), tokio 1.55.0 and libc 0.2.192. Linux runs used an `ubuntu:24.04`
container on OrbStack's Linux 7.2 VM.

## Results

| Id | Run and figure | Planted wrong version |
|---|---|---|
| J1 | 9 requests, old handler list against dispatcher: 9 of 9 replies byte-identical | wrapper dropping unknown names: red |
| J2 | compiles; 5 tests pass, two acts and a query through one dispatcher | 6 wrong additions, each a distinct compile error |
| J3 | 5 tests: `Done` carries the owner's revision; changed target refused, 0 performs | 2 plants, 3 tests red |
| J4 | 1,000 signals leave 1 slot; stuck subscriber, 10 ns per publish; replay drops 1,838 older replies, ends at owner's revision | no revision compare: stale |
| J5 | exit notice at 404 ms (macOS), 409 ms (Linux), 0 polls; after drop, 0 notices | kept registration: notice delivered |
| J6 | 20 of 20 stops within 2 s, median 3.97 ms, max 5.92 ms | stop via inbox: 0 of 20 |
| J7 | 72 runs: 21 `Never`, 0 judge calls; 6 `Judge`, exactly 1 | both plants red |
| J8 | 864 crash scenarios: 0 violations, 360 pause for the person | 500, 180 and 385 violating |
| J9 | 60 min, empty queue: 100 wakes, 0 planner calls; one report: 1 | polling: 360 calls |
| J10 | 16 planted deaths, 20 random kills: 2,000 of 2,000 lines | 2,004 (fold all); 1,996 (ack first) |
| J11 | 27 of 27 rows; 14,225 drops as gaps: 0 violations | no gap: 910; as written: 75 and 71 |
| J12 | macOS: the agent's own tool server answered | three wrong callers refused |
| J13 | `cargo test --lib bindings`: 27 passed, 14 families | none planted |
| J14 | unwinding build: 3 restarts, failed at 4th panic, exit 0 | abort: exit 134, no restart |
| J15 | macOS `Instant` is `CLOCK_UPTIME_RAW` to the nanosecond, as are tokio's timers; continuous clock 120,700 s ahead | none: a reading |
| J16 | boundary test passes the real crate graph | one service-to-service edge: fails by name |
| DC1 | fourth provider: 1 place (rows), 9 (match per field), 3 (enum returning its row) | per-field enum compiles with a provider missing |
| DC2 | 2 s, no kill: 1.5 s cleanup ends at 1,529 ms; 2 TERM-ignoring processes run at 10 s | today's 1 s kill cuts cleanup |
| DC3 | Linux VM, 200 appends, two runs: `fsync` median 1.99 and 0.76 ms; no flush 0.0008 and 0.0014 ms | none |
| OE1-R16-Q38 | an operation rebuilds 2 crates, a contract word 6; 4 of 51 modules edgeless; 247 then 260 edges | none |

The 25 count J2's six compile-fail additions; DC1 and J12's wrong callers are
left out. DC1 chose the enum returning its row; OE1 confirmed dropping Q38 and
merging R16 into R11.

## What we changed

Commits 206e5741a0, 25d3caa183 and b6ae5aee50 decide the open joints and
record each proof. Each correction went into its owning file: the admit step
split around the offer (J7), one checkpoint frame naming its sequence (J10),
the resolver's text (J11), the Tauri framework version cited as 2.13.1
(J1). Part is still uncommitted on that branch.

## What it does not show

- Sketches are not the product; none runs in CI.
- Windows is documentation only for J5, J10, J12; for J15 it is risk A18.
- DC3 is a VM whose host may not force its cache; not Linux on hardware.
- Mostly one run on one Mac, no variance; DC2 used shell children, not agents.
- The builder of each sketch judged it.
- J13 planted no drift; its schema half stays assumed.

## Sources

- Proof folders J1 to J16, DC1 to DC3, OE1-R16-Q38 and the shared workspace:
  notes and run output.
- `pnpm experiments:env`, 2026-12-22; commits above.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Tauri® is a trademark of its owner.
