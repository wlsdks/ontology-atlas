---
title: On a Mac, all 16 joints of our new design held, and trials caught 25 of 25 planted bugs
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

# On a Mac, all 16 joints of our new design held, and trials caught 25 of 25 planted bugs

## In short

We had a new design for the part of our app that works behind the screen, and we wanted to know whether its parts
fit together. The design has sixteen joints, as we call the places where two parts meet. We ran a small trial for
each, and all sixteen held. We also planted 25 bugs in the trials, and every one was caught.

Several trials corrected the design. They are sketches and not the product. Most ran once on one Mac, none ran on
Windows, and some joints that depend on the operating system were tried on macOS alone.

## Why we asked

Our desktop app starts AI agents and stops them. To stop one, several parts have to work together, from the screen
to the running program. A review of the design had found that every fault which blocked it sat in such a joint,
where nobody had walked through the steps. A joint that holds only on paper fails later, while somebody builds the
piece that needs it.

## How we tested

An agent in the role of an architect wrote one small program for each joint and ran it. Then, for most of them, it
put in a bug on purpose and ran it again, to see whether the trial notices. Four joints share one workspace of six
crates, which are Rust packages. For one joint (J13) it ran the repository's own tests instead. Four more trials
answered open questions of the design.

Most ran once. Where a trial ran more often, the number stands with its result. None of the programs is in the
repository. For each joint the design names the test that will take the place of its sketch.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and rustc 1.100.0, with the Tauri®
framework 2.13.1 (its mock runtime), tokio 1.55.0 and libc 0.2.192. Builds ran with `CARGO_BUILD_JOBS=4` under
`nice`. The Linux runs used an `ubuntu:24.04` container on the Linux 7.2 machine of OrbStack. The trials ran on 21
and 22 December 2026. We noted the machine on the second day, not during the runs, and did not sample the load.

## What we found

All sixteen joints held, and all 25 planted bugs were caught. They are spread over thirteen of the joints, which we
number J1 to J16:

| Joints | Planted bugs in each | Together |
|---|---|---|
| J2, where the compiler had to refuse them | 6 | 6 |
| J8 | 3 | 3 |
| J3, J5, J7, J9, J10 | 2 | 10 |
| J1, J4, J6, J11, J14, J16 | 1 | 6 |
| All | | 25 |

The two in J5 are the same bug, tried on macOS and on Linux. We did not count the wrong callers that J12 refused,
the faults that our own rules for J11 had at first, or the other versions in the four extra trials.

### One joint in full: stopping an agent

The agent in this trial never reads what it is sent. We tried to stop it in two ways, 20 times each, on macOS only:

| How the stop is sent | Stopped within 2 s | Time |
|---|---|---|
| Directly, through a handle on the running program | 20 of 20 | median 3.97 ms, at most 5.92 ms |
| As a message in its inbox (the planted bug) | 0 of 20 | |

So in the design a stop never waits in a queue.

### What the trials corrected

- **Permission (J7).** Before an act runs, a part that we call the judge may have to allow it. The step that admits
  an act had to be split in two, around the moment in which the exact targets are named.
- **Lost lines (J10).** One process keeps an agent's output and another reads it. After 16 planted crashes and 20
  random kills, all 2,000 lines were counted once. Counting each repeated line gave 2,004, and confirming lines too
  early gave 1,996. The design now uses a single checkpoint that names the last line it covers.
- **Status (J11).** One part works out an agent's status from several sources. If a source drops out and the gap is
  marked, the status must stay the same or become "unknown". It did in 14,225 such cases. The rules as they had been
  written broke in 75 and 71 cases and were corrected.
- **Version (J1).** The design now names version 2.13.1 of the Tauri framework, the one that ran.

## What we changed

The commits 206e5741a0, 25d3caa183 and b6ae5aee50 decide the joints that had been open and record each trial, with
the corrections above. Two more choices came out of the extra trials. A list of AI providers is written in the form
that needs 3 edits for a new one. We also dropped a planned limit on what a new operation rebuilds, and merged two
planned counts, of modules and of the dependencies between them, into one. Part of this was not yet committed when
this post was written.

## What this does not show

- The sketches are not the product, and none of them runs in CI.
- Stopping an agent (J6), keeping its output (J10) and its tool server (J12) ran on macOS only. The notice that a
  program has ended (J5) ran on macOS and Linux. None of these ran on Windows: J5, J10 and J12 rest on documentation
  there, and the clock (J15) is listed as an open risk.
- Most trials ran once on one Mac, so we cannot say how much the figures vary.
- The agent that built each sketch also judged it.
- The trial of stopping an agent gently (DC2) used small shell programs, not agents.
- The write times on Linux (DC3) come from a virtual machine whose host may not write through to the disk at once.
  They say nothing about Linux on real hardware.
- For J13, the match between the Rust types and the page's types, no bug was planted. That the tools' descriptions
  match the Rust types is still an assumption.

## Details

The sixteen joints:

| Id | What meets, and what came out | The planted bug |
|---|---|---|
| J1 | The page's calls and a new dispatcher in front of the old list: 9 of 9 replies were the same, byte for byte | A wrapper drops names it does not know: caught |
| J2 | The list of operations and the part that carries out acts: it compiles, and 5 tests pass, with two acts and a query through one dispatcher | 6 wrong additions: each gives its own compile error |
| J3 | That part and the owner of a fact: in 5 tests the result carries the owner's version, and an act on a target that had changed was refused and not carried out | 2 bugs: 3 tests fail |
| J4 | A change and the screen: 1,000 signals leave 1 entry, a stuck listener costs 10 ns a signal, and a replay drops 1,838 outdated replies and ends at the owner's version | Versions are not compared: the screen stays outdated |
| J5 | The end of a program and whoever waits for it: the notice came at 404 ms on macOS and 409 ms on Linux, with 0 polls, and nothing came once nobody was waiting | The listener is not removed, tried on both systems: a notice still comes |
| J6 | The stop and a busy agent: 20 of 20 within 2 s, median 3.97 ms, at most 5.92 ms | The stop goes through the inbox: 0 of 20 |
| J7 | The judge and the table of permissions, 72 runs: 21 where nothing may be allowed never ask the judge, 6 where it must decide ask exactly once | 2 bugs: both caught |
| J8 | The counts, the logs and a crash: 0 of 864 scenarios broke, and 360 pause for the person ([a second model](2026-12-22-architecture-crash-table-second-model.md) followed) | 3 bugs: 500, 180 and 385 scenarios break |
| J9 | A supervisor that sleeps until there is work, 60 min with nothing to do: 100 wakes and 0 calls of the planner; one report gives 1 call | It polls: 360 calls. It plans at every wake: 100 calls |
| J10 | The process that keeps an agent's output and the one that reads it: 2,000 of 2,000 lines after 16 planted crashes and 20 random kills | Repeated lines counted: 2,004. Confirmed too early: 1,996 |
| J11 | An agent's status and its sources: 27 of 27 rules, and 0 wrong answers in 14,225 marked gaps | Gap not marked: 910 wrong. Not planted: our rules as first written gave 75 and 71 wrong |
| J12 | An agent and the app's tools: on macOS the agent's own tool server got its answer | Three wrong callers: refused |
| J13 | The Rust types and the page's types: `cargo test --lib bindings` at 25d3caa183 passes 27 tests for 14 families of types | None planted |
| J14 | A crash inside one part and the rest of the app: the part restarts 3 times, is reported as failed at the 4th panic, and the app ends normally (exit 0) | Built to abort at a panic: exit 134, no restart |
| J15 | The app's clock and its timers: on macOS, Rust's `Instant` and the timers of tokio are `CLOCK_UPTIME_RAW` to the nanosecond, and the clock that also counts sleep is 120,700 s ahead | None, this is a reading |
| J16 | Packages that must not depend on each other: the real dependencies pass the test | One forbidden dependency: fails by name |

The four extra trials:

| Id | What came out | The other version |
|---|---|---|
| DC1 | Adding a fourth AI provider takes 1 edit as rows of a table, 9 with one choice per field, and 3 with one choice that returns the whole row. We took the last | With one choice per field, the code compiles although a provider is missing |
| DC2 | Asked to end, without being killed: a program that needs 1.5 s to clean up ended after 1,529 ms, within the 2 s allowed. 2 programs that ignore the request still ran after 10 s | Today's kill after 1 s cuts the cleanup off |
| DC3 | 200 appends to a file in a Linux virtual machine, two runs: median 1.99 and 0.76 ms with `fsync`, 0.0008 and 0.0014 ms without | None |
| OE1-R16-Q38 | A new operation rebuilds 2 packages and a new word in the shared contract 6. Of 51 modules, 4 have no dependency. We counted 247 dependencies, later 260 | None |

J2, J3, J7 and J16 are the four that share a workspace.

## Sources

- The notes and the output of the trials J1 to J16, DC1 to DC3 and OE1-R16-Q38. They are not public.
- The output of `pnpm experiments:env` on 22 December 2026: the machine.
- The commits named above, with the design's list of joints.
- The log of the agent that wrote the first version of this post: how the 25 add up. It is not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT. Tauri® is a trademark of its owner.

Reworded (2027-01-02): the first version is in the repository's history.
