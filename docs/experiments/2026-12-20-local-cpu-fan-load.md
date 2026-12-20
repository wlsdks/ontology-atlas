---
title: The unit lane was 80% of local push time; CI takes it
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

# The unit lane was 80% of local push time; CI takes it

## Question

The owner kept hearing the fans roar while agent sessions worked in
parallel worktrees on one Mac. Why, and what stops it? The lead, the session
coordinating the others, caused part of the load. The rest is structural:
on 2026-12-20 the unit lane took 3,247 of the 4,059 s (80%) pushes spent in
the pre-push hook, though CI reruns those tests on every landing. CI now
takes that lane; 14 days of data will show if the fans quiet.

## Why it mattered

Load on one Mac slows every session on it. The unit lane's 90th percentile
(105 s) alone exceeds the 90-second push budget of decision 75e77494.

## Method

The lead and two read-only agents read existing records on 2026-12-20.

- **Push lanes:** the pre-push hook runs parallel *lanes* (unit with Vitest,
  scripts with `node --test`, typecheck, lint, crates) and logs each lane's
  wall seconds and result, from every session, in `atlas-push-times.tsv`.
  Window: 12-16 to 12-20.
- **Process samples** of pushes and setups; macOS priority settings timed.
- **CI history** of Checks, the workflow each *landing* (`pnpm pr:land`)
  runs.

Environment: Apple M5 Pro, 18 cores, several sessions; Vitest 4.1.12; main
at 659ceab97a.

## Results

**The lead's habits:**

| Habit | Cost |
|---|---|
| Five new worktrees at once | Each: `pnpm install`, a release `site-data` build (~37 s user CPU), the MCP binary (~46 s user CPU), a cold Rust build; one reached 26 GB |
| 3 or 4 agents checking at once | Rust, Vitest, a screenshot browser |
| Whole-project jsdom measurements | ~700 CPU-s each; one stalled 21 min |
| Retried failed pushes | Every lane reruns |

**Pre-push lanes** (wall seconds; failures in parentheses):

| Day | Pushes | Unit | Scripts | Typecheck | Lint | Crates |
|---|---|---|---|---|---|---|
| 12-20 | 89 (20) | 3,247 s (13) | 785 s (7) | 192 s | 181 s | 34 s |
| 12-19 | 30 (4) | 469 s | 226 s | 60 s | 71 s | not given |

12-16: 5 pushes, 2 failed. On 12-20 failed pushes took 802 s; lanes
overlap, so columns exceed 4,059 s.

The unit lane ran 87 times (median 38 s, p90 105 s, max 265 s). Its time
went to message-catalogue branches (38%), where the hook ignores its pass
record; integration branches (32%), where any change outside the app
source, even a main merge, voids that record; and same-branch re-pushes
(58%).

**What it caught:** 15 failures. 11 ended within 4 s and passed on retry,
cause unknown: the hook deletes lane logs. Of 4 longer ones, 3 passed 4 to
8 s later, too soon for a fix. So at most ~1 real failure in three push days
(estimate). Pushes rarely overlapped (156 s of 3,731 s); we believe the fans
peak when one push (6 to 8.5 cores) meets other work.

**CI already runs these tests** on every landing: 40 runs, shard median 144
to 159 s, 2 failures. Moving the lane costs no runner minutes.

**Rejected:** `isolate: false` for jsdom (module mocks leak between files;
[the jsdom post](2026-12-20-local-test-cpu-cost.md)); `taskpolicy -c utility`
and `-b` (3.8 to 5.5 and 3.9 to 15 times slower under load); `nice 10` (no
effect).

**Elsewhere,** none of seven projects whose contributor docs we read tests
before a push; the merge gate owns the suite
([the research post](2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks.md)).

## What we changed

**Shipped:** [PR #4817](https://github.com/wlsdks/ontology-atlas/pull/4817)
caps local runners, pre-push included, at two thirds of the cores: peak
~26% lower, total CPU unchanged. Dev builds already kept only line tables
(commit 9f7942cbcb).

**Ranked fixes** (savings are estimates):

| Rank | Fix | Saving | Cost |
|---|---|---|---|
| 1 | CI owns the unit lane | ~80% of pre-push time; ~13k to 28k CPU-s on 12-20 | ~1 real failure in three push days surfaces later, in CI |
| 2 | Keep the pass record across unrelated changes | Up to 58% of unit seconds | Moot after 1 |
| 3 | happy-dom, or fewer jsdom files | ~1.3k to 3.6k CPU-s a day, low confidence | New dependency |
| 4 | Share `site-data` by content hash | ~550 to 1,300 CPU-s a day | |
| 5 | Hook tests stop needing a fresh MCP binary | ~100 CPU-s, ~5 failed pushes a day | |

Fixes 1 and 5 were being built when this was written (decision fda56087).

**Next candidates, not measured here:** fewer UI-behavior tests, keeping
tests where a silent regression is costly; a typecheck cache shared
between worktrees.

**Falsifier.** Over 14 days after landing, the change has failed if lane
seconds per push stay at or above 25% of the 12-20 level (4,059 s over 89
pushes, ~45.6 s; bar ~11.4 s, computed), or unit shards send over 2 landings
back red a week. This proxy for fan noise holds only as far as the belief
above.

**The lead's rules now:** one or two new worktrees at a time; no heavy agent
checks at once; heavy measurements only on an idle Mac, stopped near three
times baseline; no retried failing push.

## What it does not show

- **No CPU seconds per lane:** CPU figures multiply wall seconds by sampled
  cores (4 to 8.5) and are estimates.
- **Fan noise and heat were not measured.**
- **The 11 fast failures are unexplained;** flake counts are estimates.
- **happy-dom was not measured.**
- **One Mac, three push days;** the lead caused load and gathered the data.

## Sources

- The lead's facts file.
- [The research post](2026-12-20-how-fast-shipping-projects-split-local-and-ci-checks.md),
  [the jsdom post](2026-12-20-local-test-cpu-cost.md),
  [the verification contention post](2026-12-20-verification-contention-on-one-mac.md),
  commit 9f7942cbcb, decisions 75e77494 and fda56087.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
