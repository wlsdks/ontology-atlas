---
title: Three overlapping pull requests cost two ejections
doc_type: experiment
status: historical
area: formation
id: 2026-12-20-overlapping-cleanup-prs-landed-separately
date: 2026-12-20
subjects:
  - integration branch
  - pr:land
  - checks:changed worktree warning
  - brief:new
method: incident
metrics:
  prs_opened_separately: 3
  overlap_files_pair_max: 17
  overlap_files_pair_min: 6
  files_union: 286
  queue_ejections: 2
  conflicted_files_resolved: 14
  lint_fixes_after_merge: 1
  ci_runner_min_at_measurement: 157.6
  release_hold_min: 29.7
  control_overlap_files: 0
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
  models: "lead: opus high; repo-inspector: opus high"
  ci_runner: "GitHub Actions hosted runners"
  base_commit: "9b0cc3668e1110fac341db56648e92bf882c8cb0"
verdict: inconclusive
links:
  - https://github.com/wlsdks/ontology-atlas/pull/4731
  - https://github.com/wlsdks/ontology-atlas/pull/4736
  - https://github.com/wlsdks/ontology-atlas/pull/4738
  - https://github.com/wlsdks/ontology-atlas/pull/4734
  - https://github.com/wlsdks/ontology-atlas/pull/4725
  - docs/experiments/2026-12-20-test-each-merge-vs-test-once.md
---

# Three overlapping pull requests cost two ejections

## Question

What did it cost to land three parallel cleanup slices as three separate pull
requests when each pair shared 6 to 17 files, instead of through one
integration branch? One pull request was ejected from the landing queue
twice; 14 conflicted files, one lint-rule interaction and one doubled import
were fixed by hand in five commits; and the round had used 157.6 CI
runner-minutes before two of its three pull requests landed.

## Why it mattered

The repository's written rule already sends parallel work to `main` through
one integration branch. This round broke it unintentionally; why did no
guard fire in time?

## Method

A read-only repo-inspector agent measured the round at 16:47 UTC on
2026-12-19, against `origin/main` at 9b0cc3668e. Sources: each pull request's
GitHub timeline; `gh run list` job durations summed per run, skipped runs as
0; the `pr:land` logs; `git merge-tree` on each conflict merge, with every
conflicted file attributed by `git log`. Overlap is the intersection of each
pair's changed files. The later second ejection comes from the lead's landing
log and #4736's timeline.

Environment: an Apple M5 Pro, 18 cores, 48 GB, macOS 27.2.1, pnpm 10.34.9,
Git® for the merges; CI on GitHub Actions hosted runners. Nothing ran locally
under measurement, so the load fields are `none`.

## Results

**Overlap.** #4731 (failure handling, part a) and #4736 (timers) shared 17
files; each shared 6 with #4738 (failure handling, part b); together they
touched 286 files. Every conflict in #4736 and #4738 came from a
sibling.

**Timeline (UTC).**

| Time | Event | Source |
|---|---|---|
| 15:39 | Timers slice starts while both failure slices are live | #4736 commits |
| 15:43–15:49 | Overlap warning prints in slice check logs: 17, 6, 6 shared files | slice check logs |
| 15:56:52–16:30:03 | A desktop release holds all merges | release run, `pr:land` log |
| 16:01:11 | #4736 queued | #4736 timeline |
| 16:30:34 / 16:30:47 | #4731 merges; #4736 ejected | timelines |
| 16:33:40 | #4736 resolves 9 files from #4731 | commit ba9e6efd0 |
| before 16:41:21 | #4738 resolves 2 files, a lint rule and a doubled import from #4731 | e1ab779f6, 28d4f2b89, ef7274052 |
| 16:49:29 / 16:49:43 | #4738 merges; #4736 ejected again | timelines |
| 16:50:43 | #4736 resolves 3 import lines from #4738 | commit 9e27c5ea52 |
| 17:01:21 | #4736 merges | #4736 timeline |

**Impact.** #4736 took 60.2 min from queue to merge, with two ejections and
two conflict merges; #4731 took 52.7 min from ready to merge. By 16:47 the
round had used 157.6 runner-minutes (#4731 105.4, #4736 33.3, #4738 18.9); the
final total was not measured.

**What the release caused.** The 29.7-minute release hold delayed #4731 and
would have delayed one integration pull request equally. The control, docs
pull request #4734 with no overlap, waited through it too: 45.3 min and 16.6
runner-minutes.

**When separate was right.** In round two, #4723 and #4725 shared 0 files;
#4725 merged 11.5 min after it was marked ready.

**Why the guards did not stop it.**

- The written rule has no check behind it.
- The overlap warning in `checks:changed` fired late: in a slice agent's
  check log, after the code was written, saying `Nothing is blocked` and
  advising to land the smaller change early.
- The round-three briefs were written by hand without `brief:new`, so no
  owned-files list fenced the slices apart.
- `brief:new` itself does not check overlap with live slices; the lead
  confirmed this by running it.
- `pr:land` routed #4736 to the queue at 16:01 (inferred; that log was
  overwritten). It routes overlap; it does not refuse it.
- `conflicts:scan` runs only on demand and left no output (inferred).

## What we changed

| Step | State |
|---|---|
| Lead's working rule: overlapping parallel slices go through one integration branch | In use, not enforced |
| A guard at fan-out checking a new slice's files against live slices | Not built |

The failure recurred after the measurement (the 16:49:43 ejection). The
verdict is inconclusive: nothing is fixed, and the only change is a working
rule restating a written rule that already failed once, untested by any later
round.

## What it does not show

- **One incident, one day.** No variance; these are one round's costs, not a
  rate.
- **The counterfactual is an estimate.** The inspector estimated that one
  integration branch would have saved about 80–180 runner-minutes and about
  20–30 min of wall time. Not measured; the conflict work would only have
  moved to the integration merge.
- **The integration branch's own costs were not measured.** One red slice
  holds all three (16.4% of pull requests went red in the queue), and one
  review of 286 files mixes two topics.
- **CI minutes are a snapshot** before two landings; `main` push runs are
  excluded.
- **Transcripts were not read**; what the lead ran or saw is inferred.

## Sources

- The repo-inspector's landing-cost report, 2026-12-19 16:47 UTC: times,
  overlap, runner-minutes, release hold, guards.
- Timelines of #4723, #4725, #4731, #4734, #4736 and #4738.
- Commits ba9e6efd0, e1ab779f6, 28d4f2b89, ef7274052, 9e27c5ea52.
- The lead's landing log, for the second ejection.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
