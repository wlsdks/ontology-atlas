---
title: One full check took 41.5 min on a shared Mac; seven others took 11.2 to 16.8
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

# One full check took 41.5 min on a shared Mac; seven others took 11.2 to 16.8

## In short

Before a large change goes to `main`, we ran every check of the repository on one Mac, where several AI agents were
at work too. We wanted to know what that costs. We timed eight such runs for one large change. Seven
took 11.2 to 16.8 minutes. One took 41.5, about 2.5 times the slowest of the others.

We cannot say how much of that came from the other sessions, because nobody measured the load. The slow run also had
more to do, since none of its steps could be skipped. The result is therefore undecided, and nothing had changed
when this was written.

## Why we asked

Several sessions built, tested and ran agents on this Mac at the same time. We had a queue for heavy commands and a
guard that waits while the machine is busy. Even so, the maintainer saw sessions become 2 to 5 times slower. That is
a report and no measurement.

## How we tested

We read the times from the logs of eight full checks. They belong to one large feature that was [joined from many
branches](2026-12-20-merge-only-integration-live-use.md). A log gives the wall time of the run and the seconds of
each step.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1. The load was not sampled in any run,
and how many other sessions ran checks at the same time was not recorded.

## What we found

Run 6 took far longer than the others:

| Run | Wall time | Note |
|---|---|---|
| 1 | 905.92 s (15.1 min) | |
| 2 | 1009.83 s (16.8 min) | |
| 3 | 811.93 s (13.5 min) | |
| 4 | 911.20 s (15.2 min) | |
| 5 | 767.99 s (12.8 min) | |
| 6 | 2487.16 s (41.5 min) | Nothing could be skipped, and other sessions were at work |
| 7 | 672 s (11 min 12 s) | 60 results from before were used again, which saved about 1 min 53 s |
| 8 | 733 s (12 min 13 s) | 89 results from before were used again, which saved about 1 min 59 s |

A newer `main` had changed the input of every step, so none could be skipped, and other sessions were loading the
Mac, which we did not measure. The cause was not settled.

### Tests in a real browser take the largest part

We have the single steps for run 5, which took 767.99 s. These are the four whose time we noted:

| Step | Time |
|---|---|
| Tests in a real browser | 286.3 s, which is 37% of the run |
| Rust tests | 154.1 s |
| Unit tests of the changed code | 87.5 s |
| Tests that compare the answers of our MCP server, which agents call, with recorded ones | 73.0 s |

Many of the browser tests ran whatever was changed. In runs 7 and 8 that was true of 22 of the 33 test files.

## What we changed

Nothing when this was written. We had an idea to test next. The checks of the whole repository would move to CI,
where they cannot disturb the sessions on the Mac, and only the checks of changed code would stay local.

We will call that better if three things hold. Every failure that the local run finds is still found. The time from
the last merge to a passed check is no longer than in December 2026, when this was written. And we have measured how
much a running check slows the commands of other sessions, where so far we had only a report. The next run was also
to record the load (`sysctl vm.loadavg`) and how many other working folders run checks, at its start and its end.

## What this does not show

- Nobody measured the load or counted the other sessions. We can put no number on how much they slow a check, or how
  much a check slows them.
- The times of single steps come from one run and may be different in others.
- Each run had another state of `main` to check, so the eight times are not repeats of one measurement.

## Details

The minutes in the table are rounded to one decimal.

Of the 22 files that always ran, 20 stand in one shared list and 2 are named on their own.

The three conditions ask for a purpose and set no limit on size. We had learned that from [an experiment with a
sandbox](2026-12-20-sandbox-choke-point-and-class-table.md).

## Sources

- The results file of runs 1 to 6 and the logs of runs 5, 7 and 8, for the times, the steps and the results used
  again. They are not public.
- The main session's notes, for what the maintainer reported.
- The posts on [joining 26 merges](2026-12-20-merge-only-integration-live-use.md) and on [checking once after 8
  merges](2026-12-20-test-each-merge-vs-test-once.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2027-01-02): a later measurement found that unit tests took most of the time of local pushes, and moved them to CI [newer post](2026-12-20-local-cpu-fan-load.md).

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it named two causes of the slow run 6, a newer `main` that left no step to skip and load from other sessions, though it said itself that nobody had measured the load. Another post of that day names only the newer `main`. The cause was not settled.
