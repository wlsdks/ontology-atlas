---
title: Checking once after 8 merges saved 23.8% of the time, short of the 30% we had set
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-test-each-merge-vs-test-once
date: 2026-12-20
subjects:
  - integration:add
  - integration:pr
  - checks:changed
method: trial
metrics:
  runs_per_arm: 2
  merges: 8
  wall_s_median_a: 1461.2
  wall_s_median_b: 1113.2
  wall_saving_pct: 23.8
  wall_saving_pct_threshold: 30
  cpu_s_median_a: 6665.5
  cpu_s_median_b: 4558.5
  cpu_saving_pct: 31.6
  per_merge_check_failures: 0
  final_failed_checks_a: 1
  final_failed_checks_b: 3
  faults_planted: 1
  faults_caught: 1
  bisect_steps: 3
  bisect_wall_s: 20.9
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 14.52
  load_avg_1m_max: 77.9
  concurrent_agent_sessions: 2
  worktrees: 18
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus high"
  ci_runner: none
  base_commit: "73cbd29c699bf2a7831f57ac5f81814ef0a8ee4a"
verdict: rejected
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4718
  - docs/experiments/2026-12-20-overlapping-cleanup-prs-landed-separately.md
---

# Checking once after 8 merges saved 23.8% of the time, short of the 30% we had set

## In short

When several AI agents build parts of one change, we joined their branches one by one and checked after each merge.
We wanted to know whether one check at the very end is faster without losing a failure. It took 1113.2 s where
checking after every merge took 1461.2 s, both medians of two runs. That is 23.8% less, and we had asked for 30%, so
we kept our rule.

No failure was lost. The checks between the 8 merges found nothing at all, and the one at the end found everything
the other way did. With two runs each on a heavily loaded Mac, the true size of the saving is uncertain.

## Why we asked

Our command for joining branches ran checks after every merge. An earlier look at it had estimated about 5 to 13
minutes for each merge, and about 0.4 faults between parts found for each set of branches joined. Merging everything
first could be cheaper. If the check at the end fails, `git bisect` can search for the merge that caused it.

## How we tested

We repeated real work: the eight branches of #4718, joined in their original order onto 73cbd29c69. Every merge went
through without a conflict and gave the same files as the original.

- **After each merge:** check what that merge changed, then at the end look for unused exports and check the types.
- **Once at the end:** do all eight merges, then check everything that changed, then run the same two final checks.

The two ways took turns, each starting without any result kept from before. The time runs from the first merge to
the last check.

Before any run we had fixed what we expected, a median saving of at least 30%, and what would speak against it: a
saving below that, a failure that only the first way finds, or a search of more than 3 steps.

To test the search, one further run held a planted bug. The fifth branch got a new name for something that the
fourth still calls by its old one, so each part compiles alone and the two together do not.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and the Node.js® runtime v24.24.0, with
2 agent sessions and 15 to 18 working folders. The load over one minute was 14.52 to 27.48 when the runs started and
reached 77.9. The runs took place on 2026-12-19 between 17:00 and 18:43 UTC.

## What we found

### The saving missed its mark

Checking once at the end took 23.8% less time, where we had asked for at least 30%. Each way ran twice, and
processor time is the sum over all cores:

| Way of checking | Wall time, median (range) | Processor time, median |
|---|---|---|
| After each merge | 1461.2 s (1271.9–1650.4) | 6665.5 s |
| Once at the end | 1113.2 s (1058.5–1167.9) | 4558.5 s |

Processor time fell by 31.6%. The ranges of wall time do not overlap, but two runs each cannot fix the size of the
gap. The saving differed widely between the two pairs of runs. After the first pair we had to switch off `sccache`,
a cache for Rust builds. The saving was 35.9% with the cache and 8.2% without it.

One run is unexplained. The first run with checks after each merge took 378.5 s longer than the second. The cache
and the load both differed between them.

### The check at the end found at least as much

All 16 checks between merges passed, 8 in each of the two runs. Those checks left out the slower ones, such as the
tests in a real browser. The two final checks then found 5 unused exports.

Checking once at the end found the same 5. It also showed one failing browser test and two failing tests of our
repository's rules, which the first way never ran.

### The search found the planted bug in three steps

The type check failed on the planted bug. `git bisect` then tried the state after merge 4, which was good, and after
merges 6 and 5, which were bad. It correctly named merge 5 after 20.9 s.

So of the three things that would speak against the idea, one came true: the saving stayed below 30%.

## What we changed

Nothing. The command went on checking after each merge. We planned a second trial against the
procedure we really use, and a try on real work.

## What this does not show

- There were two runs for each way, on one Mac under heavy load, and the build cache changed halfway. The savings of
  35.9% and 8.2% show how far the results spread.
- Our real procedure also ran the full check at the end, which the first way here left out. We had planned it so by
  mistake. With it, the first way would have taken longer, so we believe that the real saving is larger. We did not
  measure it.
- This was one set of branches without conflicts. With another set, the checks between merges might find something.
- The planted bug was a single type error, and the build caches were warm. We did not measure a search for a bug
  that only a browser test finds.
- The agent that built the procedure also wrote the trial.

## Details

Every run, with the failed checks of 34 for the second way:

| Run | Way | `sccache` | Wall time | Processor time | Failed checks |
|---|---|---|---|---|---|
| a1 | After each merge | On | 1650.4 s | 6312 s | Unused exports |
| b1 | Once at the end | On | 86.6 s | 113 s | Stopped after 6 of 34, left out |
| b1′ | Once at the end | On | 1058.5 s | 3961 s | 3, and 1 from the environment; unused exports |
| a2 | After each merge | Off | 1271.9 s | 7019 s | Unused exports |
| b2 | Once at the end | Off | 1167.9 s | 5156 s | 3; unused exports |
| Planted bug | Once at the end | Off | 838.2 s | 4594 s | 5; unused exports and types |

What went differently from the plan:

1. The plan for the second way lacked the setting that goes on after a failure. Run b1 stopped at the first one. We
   left it out and repeated it with the setting as b1′.
2. `sccache` broke the Windows check in b1′. Later runs went without it, so each way has one run with it and one
   without.
3. The trial ran in a copy of the repository that kept its own record of passed checks.
4. In that copy, `main` was held at the starting commit.
5. Two branches that had been merged twice in the original were merged once here. The files came out the same.
6. The first planted bug conflicted with merge 6, so we moved it.
7. The first way left out the full check at the end that our real procedure had. It was lighter than the real one
   and found less.

The checks between merges left out unused exports, the Windows check for Rust, the check of the desktop app, the
tests of our rules and the browser tests.

## Sources

- The plan, written before any run, and the results file with the runs, the steps and the changes of plan. They are
  not public.
- The recorded environment and the logs of the load, the steps and the search. They are not public either.
- #4718, for the branches. The estimate for each merge comes from a report on the cost of merging, which is not
  public. Another post uses [the same report](2026-12-20-overlapping-cleanup-prs-landed-separately.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT. Node.js® is a trademark of its owner.

Follow-up (2027-01-02): the try on real work joined 26 merges and found 3 defects in one check at the end [newer post](2026-12-20-merge-only-integration-live-use.md).

Reworded (2027-01-02): the first version is in the repository's history.
