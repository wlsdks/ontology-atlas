---
title: After a review found 3 gaps, our crash design held in all 2,704 simulated scenarios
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

# After a review found 3 gaps, our crash design held in all 2,704 simulated scenarios

## In short

We are designing a part of our app that starts AI agents on its own, up to a limit. Whatever crashes and whenever it
does, one request must never start two agents. A first simulation had found no fault, but a code review then found
three cases that it had not tried. We repaired the design and simulated 2,704 scenarios, those cases among them.
None broke it.

The simulation can see such faults. We planted six bugs in the design, one after another, and each of them broke
between 56 and 766 scenarios. It is a model, though. It uses no real files, and the agents that built it also judged
it.

## Why we asked

In the new design, two parts work together to start an agent. The supervisor decides and counts the attempts in a
file. The other part carries out each act, such as starting an agent, and writes it into a log. A crash can fall
between two of these writes, and then the files disagree.

Our [first simulation](2026-12-22-architecture-joint-proofs.md) passed in all of its 864 scenarios. The code review
found what it had left out:

1. The supervisor restarts while the app keeps running, and an act is still waiting for a person's approval. The
   supervisor took its request as used up and could go on to the next. The person could still approve the first, and
   a request that counted as used then started an agent.
2. After a reboot, the design said "did not start" of an agent that may have run.
3. Somebody puts back an older copy of the file with the counts. That reset the limits.

## How we tested

We changed the design in three places:

- Asked about an act that is still under way, the part that carries it out now says so.
- If the log announces an act from before a reboot and does not show that it began, the act counts as unsettled and
  the attempt as used.
- Before each write of the counts, a number in the system's keychain goes up, and the file carries that number. If
  the two differ, the work pauses.

The simulation is a small Rust program that goes through every combination:

| What varies | Values |
|---|---|
| Where the first run crashes | 13 points, one of them between the keychain and the file |
| Where the recovery crashes | the same 13 points |
| What stops | four kinds: the app, with or without a helper process that keeps its agents alive; the whole Mac, in a power cut; and, new in this simulation, the supervisor alone |
| The supervisor's own log | kept, or deleted |
| The file with the counts | kept, or an older copy put back |

We ran it once for the repaired design and once for each of six versions with a planted bug, which is one put in on
purpose. Three of those bugs came from the first simulation, and three bring back the gaps from the review.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and rustc 1.100.0, on 22 December
2026, built with `cargo build --offline` and default settings. We noted the machine after the run. Load, open
sessions and worktrees were not recorded.

## What we found

The repaired design broke in 0 of 2,704 scenarios. Every planted bug was caught, the gaps of the review (the last
three rows) among them. The second column counts scenarios of the 2,704:

| Planted bug | Broken scenarios | What goes wrong |
|---|---|---|
| A request is sent again | 642 | one request runs twice (464) |
| A finished act is not reported as finished | 180 | it is taken as lost (184) |
| The attempts are counted from the supervisor's log | 469 | a deleted log resets the limit (352 double runs) |
| The supervisor is not told that an act is still under way | 56, all with the supervisor alone restarted | a used request runs (60), or two agents live at once (44) |
| After a reboot the answer is "did not start" | 169, all power cuts | it is said of an agent that did start |
| The file with the counts has no number | 766 | an older copy resets the count, and one request runs twice (608) |

The figures in brackets count single violations, and one scenario can hold several. The bug with the reboot changes
only the answer. What runs, and when it pauses, is as in the design.

### The design pauses for the person in 1,881 scenarios

In 1,881 of the scenarios the design stops and waits for the person. Most of them are those in which an older file
was put back:

| Cause of the pause | Scenarios |
|---|---|
| An older copy of the counts was put back (each such run pauses) | 1,352 |
| The crash fell between the keychain and the file | 147 |
| The supervisor's log was deleted | 256 |
| Other acts that stayed unsettled | 126 |

These are scenarios that we listed, each counted once. They do not say how often a person would meet a pause.

## What we changed

The three repairs went into the design documents, on acts and on crashes. We also proposed a time limit for the
write to the keychain and did not measure it. When this post was written, the changes were not committed yet; the
branch stood at d2ec0c2cd5.

## What this does not show

- The simulation uses no real files. It assumes that what was written out before a crash is there after it.
- It also takes a write to the keychain as lasting once it has returned.
- It leaves out how the log is shortened and how interrupted work is resumed.
- Each version ran once, on one machine, and the builders of the model judged it.
- The program is not in the repository, so a reader cannot run it again.

## Sources

- The notes and the output of both simulations, which are not public.
- The code review: its findings 2, 6 and 7 are the gaps 1, 2 and 3 above.
- The output of `pnpm experiments:env` on 22 December 2026: the machine.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
