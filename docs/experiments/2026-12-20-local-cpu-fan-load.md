---
title: Unit tests took 80% of a day's push checks; in three days they caught ~1 fault at most
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-local-cpu-fan-load
date: 2026-12-20
subjects:
  - prepush:unit
  - prepush:scripts
  - worktree:setup
  - vitest:jsdom
method: audit
metrics:
  window_days: 5
  push_days: 3
  pushes_2026_12_20: 89
  pushes_failed_2026_12_20: 20
  prepush_wall_s_2026_12_20: 4059
  prepush_wall_s_failed_2026_12_20: 802
  unit_lane_runs_2026_12_20: 83
  unit_lane_s_2026_12_20: 3247
  unit_lane_share_pct_2026_12_20: 80
  unit_lane_failed_2026_12_20: 13
  scripts_lane_s_2026_12_20: 785
  scripts_lane_failed_2026_12_20: 7
  typecheck_lane_s_2026_12_20: 192
  lint_lane_s_2026_12_20: 181
  crates_lane_s_2026_12_20: 34
  pushes_2026_12_19: 30
  pushes_failed_2026_12_19: 4
  unit_lane_s_2026_12_19: 469
  unit_lane_runs: 87
  unit_lane_s_median: 38
  unit_lane_s_p75: 68
  unit_lane_s_p90: 105
  unit_lane_s_max: 265
  unit_lane_proven_skips: 12
  unit_lane_repush_share_pct: 58
  unit_lane_failures: 15
  unit_lane_failures_fast: 11
  unit_lane_real_failures_est: 1
  ci_unit_contract_runs: 40
  ci_unit_contract_failures: 2
  ci_checks_min_median: 5.5
  ci_checks_min_p90: 12.7
  unit_lane_cpu_s_per_day_low_est: 13000
  unit_lane_cpu_s_per_day_high_est: 28000
  peak_cores_drop_pct: 26
  worktrees_started_at_once: 5
  falsifier_window_days: 14
  falsifier_prepush_s_per_push_baseline: 45.6
  falsifier_prepush_s_per_push_max: 11.4
  falsifier_red_unit_landings_per_week_max: 2
verdict: adopted
links:
  - "#4817"
  - commit 9f7942cbcb
  - commit 659ceab97a (main when the data was read)
  - decision 75e77494
  - decision fda56087
  - docs/experiments/2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks.md
  - docs/experiments/2026-12-20-local-test-cpu-cost.md
  - docs/experiments/2026-12-20-verification-contention-on-one-mac.md
---

# Unit tests took 80% of a day's push checks; in three days they caught ~1 fault at most

## In short

Several AI agents work on our code at once on one Mac, and its fans kept roaring. We looked for what kept the
machine so busy. On 20 December 2026, unit tests took 3,247 of the 4,059 seconds that our checks before a push ran,
or 80%. CI ran the same tests again before each merge. In three days with pushes, the local tests failed 15 times,
and we estimate that at most about one of these was a real fault.

We moved the unit tests to CI. Whether this made the fans quieter is open: we measured neither noise nor heat, and
we set out to judge the change by 14 days of push times.

## Why we asked

The maintainer kept hearing the fans of the Mac on which our AI agents work. Each agent has a working folder of its
own there, and a main session hands out the work. Load on the Mac also slows down every one of them.

We had set ourselves a limit of 90 seconds for the checks before a push (decision 75e77494).

## How we tested

A hook runs our checks before each push. At the time it started five groups at once: unit tests, tests of our own
scripts, types, style, and the boundaries between our Rust packages. It noted how long each group took and whether
it passed. The main session and two more agents read those notes for 16 to 20 December. They also read the history
of our CI, and looked at how many processor cores some pushes and new working folders used.

Where we give processor time for a group of checks, it is an estimate: the time on the clock times the number of
cores we saw in use, which was 4 to 8.5.

**Environment.** A Mac with an Apple M5 Pro (18 cores) and several agent sessions at work, Vitest 4.1.12, our `main`
at commit 659ceab97a. The models were not recorded.

## What we found

### Unit tests took most of the time

On both busy days, unit tests were the largest group. The groups ran side by side, so they add up to more than the
total:

| Day | Pushes | Of these failed | Unit tests | Our scripts | Types | Style | Rust boundaries |
|---|---|---|---|---|---|---|---|
| 20 December | 89 | 20 | 3,247 s | 785 s | 192 s | 181 s | 34 s |
| 19 December | 30 | 4 | 469 s | 226 s | 60 s | 71 s | not given |

On 16 December there were 5 pushes, and 2 failed. On 20 December, the failed pushes alone took 802 s. The unit tests
failed 13 times that day, and the tests of our scripts 7 times.

The unit tests did not run at each push. The hook ran them only when a change called for some, and it left out what
it knew to have passed. In half of their 87 runs over those days, they were done in 38 s. One run in ten took 105 s
or more, which is over our limit for all checks together. The longest took 265 s.

Much of this was repetition. Pushing the same branch again made up 58% of the time that the unit tests took. The
hook remembered what had passed, but it forgot that too easily. It ignored its memory on branches that changed the
app's texts (38% of the time). On branches that joined others (32%), any change outside the app's own code wiped it.
These shares overlap.

### They caught at most about one real failure

Of the 15 failures of the unit tests, 11 came within 4 s and were gone at the next try. We do not know why, because
the hook deleted its logs. Of the 4 longer ones, 3 passed when they were run again 4 to 8 s later, which is too soon
for anyone to have repaired something. That leaves at most about one real failure in three days with pushes, which
is an estimate.

CI ran the same tests before each merge, and in 40 runs they failed twice. So moving them away from the Mac costs no
further time in CI.

### The main session added to the load

Part of the load came from how the main session handed out work:

| What it did | What that cost |
|---|---|
| Set up five working folders at once | For each, packages to install, two programs to build (about 37 s and 46 s of processor time) and all Rust code to compile. One folder grew to 26 GB |
| Let 3 or 4 agents run their checks at once | Rust, unit tests and a browser for pictures of the screen, all together |
| Measured all tests that need a stand-in for a browser | About 700 s of processor time a run. One run hung for 21 min |
| Tried failed pushes again | Every group of checks ran again |

Pushes themselves rarely ran at the same moment: for 156 of 3,731 s. Our notes do not say which pushes these 3,731 s
cover. They are fewer than the 4,059 s of 20 December alone. We believe that the fans are loudest when one push,
which uses 6 to 8.5 cores, meets other work.

## What we changed

On 20 December 2026 we left the unit tests to CI, and the hook to run the rest (decision fda56087). The price is
that a real failure, about one in three days with pushes, shows up later, in CI. We had also read how [seven
open-source projects](2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks.md) do it, and none of their
guides describes such a hook.

From #4817 on, checks on the Mac, including those before a push, could use only two thirds of the cores. With this
limit, the unit tests used about 26% fewer cores on average. The work stays the same, so a run takes longer. The
fans were still heard three times in a day. Since 26 December 2026, one heavy step runs at a time, with a third of
the cores (29a1d55fc9).

The main session got new rules as well. It was to set up one or two working folders at a time, not to let several
agents run heavy checks at once, and to measure heavy things only when the Mac was idle. It was to stop a
measurement that took about three times as long as normal, and not to repeat a push that failed.

We wrote down when the move has failed. Over the 14 days after it, the checks had to take less than 25% of the time
for each push that they took on 20 December. That was about 45.6 s, so the mark was about 11.4 s. And no more than 2
merges a week were to come back because of unit tests.

## What this does not show

- We did not measure the fans or the heat. The time of the checks stands in for them, and that holds only if our
  belief about the fans is right.
- No group of checks was measured in processor time. Those figures are estimates.
- The 11 quick failures have no explanation, and how many tests fail at random is an estimate.
- This is one Mac and three days with pushes. The main session caused part of the load and also collected the data.

## Details

Five repairs were ranked by what they would save. All savings are estimates:

| Rank | Repair | Saves | Costs |
|---|---|---|---|
| 1 | CI runs the unit tests | About 80% of the time before a push, or about 13k to 28k s of processor time on 20 December | About 1 real failure in three days with pushes shows up later |
| 2 | The hook keeps its memory when unrelated files change | At most 58% of the time of the unit tests | Not needed after the first |
| 3 | A lighter stand-in for the browser (happy-dom), or fewer tests that need one | About 1.3k to 3.6k s of processor time a day, with low confidence | A new package |
| 4 | Working folders share a program they all build | About 550 to 1,300 s of processor time a day | None noted |
| 5 | Tests of the hook no longer need a fresh build of our server for agents | About 100 s of processor time and about 5 failed pushes a day | None noted |

The first and the last were being built when the first version was written. We did not measure happy-dom.

We turned down three ideas:

- Let test files share one stand-in for the browser (`isolate: false`). What one file replaces then leaks into the
  next. Another [post](2026-12-20-local-test-cpu-cost.md) has the details.
- Give the checks a low priority with the macOS tool `taskpolicy`. Under load they took 3.8 to 5.5 times as long
  with `-c utility`, and 3.9 to 15 times with `-b`.
- Start them with `nice 10`. It had no effect.

Two more ideas were not measured: to write fewer tests of how the screens behave, and to share the results of the
type check between working folders.

CI split the unit tests into parts. Over the 40 runs, the median time of a part was 144 to 159 s. Our debug builds
of Rust already kept only line numbers for finding faults (9f7942cbcb).

## Sources

- The notes of our hook on each push, samples of running programs and the history of our CI, as the main session put
  them together for this post. They are not public.
- [#4817](https://github.com/wlsdks/ontology-atlas/pull/4817): the limit on cores.
- Commit 29a1d55fc9: one heavy step at a time.
- Decisions 75e77494 (the limit of 90 seconds) and fda56087 (unit tests in CI), and commit 9f7942cbcb.
- The posts on [other projects](2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks.md), on the
  [stand-in for the browser](2026-12-20-local-test-cpu-cost.md) and on [checks that get in each other's
  way](2026-12-20-verification-contention-on-one-mac.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the limit on cores lowers the peak by about 26%. What #4817 measured is an average, and of the unit tests alone: 6.4 cores in use instead of 8.7, which is about 26% fewer. Such a run took a third longer, for the same processor time.

Correction (2027-01-02): it said that none of the seven projects tests before a push. Three of their guides ask contributors to run tests by hand before a pull request, as the corrected post on those projects shows. None describes a hook that runs unit tests.
