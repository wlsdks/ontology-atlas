---
title: "A scheduled run is paid for once, however Atlas is closed"
doc_type: improvement
status: current
area: automations
date: 2026-12-25
result: "three openings, each closed in the middle of a run: 3 paid agent turns and no history line before, 1 turn and 1 line after"
---

# A scheduled run is paid for once, however Atlas is closed

## The problem

A scheduled run wrote its next due time and its history line after the agent had answered. If Atlas was
closed in between, the next start paid the agent again, and no line told of the first run.

The plan (S19) wanted scheduled work in Rust, with two new crates, counters and receipts.

## What we did

We measured the fault first. One write in the right order was enough
(`src/views/library/lib/rounds/run-claim.ts`):

- Before the agent is asked, the run's id and the next due time go to `rounds.json` together.
- At the end, the history line is written before the id comes off.
- An id found when the folder opens becomes one "cut short" line.

Two neighbours were repaired too: a slow sign-in check lost a due run, and one unknown kind of schedule
stopped all others.

## What it saved

From 3 turns and no line to 1 and 1, with the real scheduler, a stand-in agent and simulated files; "after"
is the prototype. A test closes the built code after every step: never two turns, always one line.

## What we compared it with

| Design | New lines (estimate) |
|---|---|
| One write (chosen) | about 100 (built: 137, without tests and texts) |
| Clock in Rust | about 900, and the agent still needs the page |
| The app's log of actions | about 300, and two files to join |
| A "started" history line | about 150; older versions call it damaged |

**Ask what the plan's part must hold, and measure the fault before building the part.** A scheduled run has
nothing to resume.

## What it can miss, and when to go back

A cut run no longer runs again by itself, even if the agent was never asked; Run now does it. Two computers
sharing one synced folder can still both pay. A real agent, quit or sleep was not tried. Reconsider Rust when
an agent can run without the page.

## Where the idea came from

A common practice: record the claim before the work.

## Commits or pull requests

`40d35a267f`, `ba70983c8c`, `ede3ee4a65`, `f994afa892` (the plan); not on `main` when written. The three
openings and the estimates come from design notes outside the repository.
