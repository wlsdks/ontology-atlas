---
title: "The checks that fail most run first"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "34 recorded runs that stopped at a red step would have known it after 50 minutes together, not 111; calculated"
---

# The checks that fail most run first

## The problem

A local run stops at the first red step, so what ran before it only delays the answer. In 186 recorded
runs (24 December 20:25 to 25 December 12:44), 62 ended red. They took 403 of 1,020 minutes.

Two steps held 41 of the 99 red ones: the contract tests with 20, about 37 s each, and clippy with 21,
about 52 s each. Both ran late. The order puts slow steps last and knew them by the words of the command,
`cargo` or `playwright`. `pnpm rust:test` and `pnpm catalogue:check` name neither, so the app's Rust
tests, 170 s on average and red in 6 of 74 runs, went before the contract tests and clippy. One run took
12.6 minutes to say that a contract was broken, nine of them in Rust tests that passed.

## What we did

The order is now: last run's failures, fast static checks, contract tests and clippy, the other tests,
then Rust's tests, the catalogue and slow builds. It is `orderSteps` in `scripts/lib/ci/check-steps.mjs`.
Nothing is left out, and what a parallel slice runs is unchanged.

## What it saved

The recorded runs, put in the new order by the same function:

| 34 runs that stopped at their one red step | Before | After |
|---|---|---|
| Time to the red step, together | 111 min | 50 min |
| Median | 118 s | 60 s |
| Longest | 754 s | 608 s |

No run learns of its fault later. This is calculated. It is time until the answer, and not all of it is
saved work: a step that passed before the red one is not run again when the repair leaves its inputs
alone. A green run takes as long as before.

## What we compared it with

- An order by red steps per second for every kind of step: 37 minutes instead of 50 on the runs it was
  drawn from. Refused for now: most kinds had fewer than 8 red steps, so it would follow chance.
- Fewer workers for the contract tests, 4, 6 and 9 instead of the usual share: the processor time stays
  the same. Six took 29 and 18 s, the usual share 16 and 22 s, so load decided and not the setting.
- Taking the two slowest files out of the contract tests: 15.8 and 16.4 s with them, 15.3 and 16.8 s
  without. All their file reads take 1.3 s together, so there is no repeated work to remove.

## Looked at and left: a run that goes on after a failure

`--keep-going` runs the rest after a red step, to name every failure at once. In 206 recorded runs (to
25 December, 14:05) 32 went on. They took 320 minutes, 202 of them after the first red step, and 19 of the
32 found another failure there.

The idea was to leave the app's Rust tests for the next run once a Rust check is red, since the repair
changes Rust and so voids their pass. Replayed in the new order:

| Runs that went on | Until 11:26 on 25 December | After it |
|---|---|---|
| Runs | 24 | 8 |
| With app tests after a red Rust check | 12 | 4 |
| Their time when they passed | 24.5 min | 4.8 min |
| Runs where they failed, which would be known a run later | 2 | 2 |

At 11:26 the app's pass [stopped counting every file as its input](a-crate-reruns-for-the-files-it-reads.md),
so the older column shows a cost that is gone. In the newer one the change would save at most 4.8 minutes
and cost two more rounds, of 4.2 minutes at the median for a green run. Not built. Eight runs are few: count
again after 100 newer ones, and build it if the passed time is more than twice what the extra rounds take.

Leaving the browser specs for later was refused too: where the next run is known, 1 of their 8 minutes ran
again, because each spec file keeps its own pass.

## What it can miss, and when to go back

Nothing is checked less. The 28 red runs that were told to go on past a failure gain nothing. Go back, or
draw the order again, if in the next 100 recorded runs other steps are red more often for their time.

## Where the idea came from

Our own logs; no outside source.

## Commits or pull requests

Branch `perf/catalogue-and-contracts`.
