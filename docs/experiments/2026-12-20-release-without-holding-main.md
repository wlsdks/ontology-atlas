---
title: Our last five releases blocked every merge for about 57 minutes on average
doc_type: experiment
status: historical
area: harness
id: 2026-12-20-release-without-holding-main
date: 2026-12-20
subjects:
  - release-macos
  - pr:land
  - release hold
method: trial
metrics:
  baseline_hold_min_run_data: 284
  baseline_hold_releases_run_data: 5
  baseline_hold_min_per_release: 57
  baseline_hold_min_all_est: 579
  baseline_hold_releases_all: 9
  baseline_hold_min_2026_12_18: 234
  baseline_hold_min_2026_12_19: 211
  baseline_versions: 10
  baseline_versions_cut_again: 5
  baseline_hold_cap_min: 120
  baseline_reruns: 13
  baseline_reruns_red_again: 8
  baseline_rerun_red_job_min_est: 33
  baseline_reruns_masking_flakes: 3
  window_days: 3
  baseline_published_releases: 8
  baseline_published_2026_12_17: 3
  baseline_published_2026_12_18: 3
  baseline_published_2026_12_19: 1
  baseline_tags_cut_2026_12_17: 2
  baseline_tags_cut_2026_12_18: 4
  baseline_tags_cut_2026_12_19: 3
  baseline_bug_issues: 0
  baseline_fix_merges: 15
  baseline_fix_merges_cause_in_published: 1
  baseline_fix_merges_cause_unknown: 12
verdict: inconclusive
links:
  - docs/experiments/2026-12-20-cross-platform-antipattern-audit.md
  - docs/experiments/2026-12-20-merge-only-integration-live-use.md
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
  models: "lead: opus unrecorded; repo-inspector: opus high"
  ci_runner: "GitHub Actions"
  base_commit: "a6f6c6c4cef139a8ec7cdfff8ec7ec1e8c545aa4"
---

# Our last five releases blocked every merge for about 57 minutes on average

## In short

Until 20 December 2026, nothing else could be merged while we released our desktop app. We wanted to release several
times a day without that wait, and before changing how releases work, we measured what they cost. The last five
releases blocked merging for 284 minutes together, about 57 on average. Of the last 10 versions, 5 had to be made a
second time.

This post holds the measurement and the rules by which we will judge the change. It holds no result, because the
change had not been made. One release waited hours for an approval. It counts with 120 minutes, because our merge
command waited no longer than that.

## Why we asked

A release could start only from the newest commit on `main`. So while one was running, every other change had to
wait. When a release failed, it was made again from whatever `main` had gained by then.

The maintainer wanted several small releases a day, and `main` never blocked.

## How we tested

**The planned change.** A release may be built from any commit that `main` has had, if CI passed on it. Exactly that
commit is built, and the block on merging is deleted. At a6f6c6c4ce, our merge command also repeats failed CI jobs,
those with a failed test among them. After the change it repeats only those that failed for a fault of the CI
itself, such as a cancelled job or a missing machine, and never a failed test or lint.

**The comparison.** We take the first 3 days, in UTC, after the change lands, and compare them with the figures
below, from before it.

**What counts as a defect after release.** We fixed this beforehand too. It is a repair in a later release whose
commit names a cause that came in with an earlier published release. An issue with the label "bug" opened in those
days counts as well. A repair that names no cause counts as unknown.

**How we will decide.** The change stays if none of the signs against it appears and all of these hold:

1. What each release ships is the same as the commit it is tagged with. That would show that a release does not need
   the block to ship the right code.
2. Each new safeguard has a test that fails when the safeguard is removed. There are four: the commit was on `main`,
   its CI passed, it contains the newest stable release, and its workflow files match.
3. Merging is blocked for 0 minutes, and neither the share of versions made again nor the defects per release rise.

It is rejected if one of these signs appears:

- A release ships something other than its tagged commit.
- A release is built from a commit that `main` never had, that did not pass CI, or that is older than the newest
  stable release.
- Defects per release rise above the rate before the change.
- The merge command repeats a failure that would fail every time, or a test that fails at random passes on a repeat
  without being reported.

With fewer than 3 releases in the three days, or if too many repairs name no cause, the result is undecided.

**Environment.** Releases and CI run on GitHub Actions. The figures were read at commit a6f6c6c4ce on a Mac with an
Apple M5 Pro and macOS 27.2.1.

## What we found

There was no result when this was written. These are the figures before the change. The sums of blocked minutes come
from two sets of releases, a small one with records and a larger one that is partly estimated:

| What | Before the change |
|---|---|
| Merging blocked by a release | 284 min over five releases, about 57 on average, from the records of the runs |
| The same, with older releases estimated | 579 min over 9 releases (see the limits below) |
| On single days (UTC), from the larger set | 234 min on 12-18, 211 min on 12-19 |
| Versions made a second time | 5 of 10 |
| Releases published (UTC) | 3 on 12-17, 3 on 12-18, 1 on 12-19, 1 on 12-20 until 03:18 |
| Versions tagged on the same days | 2, 4, 3 and 2 |
| Versions tagged and never published | 4 |
| Known defects after a release | 1 in 8 published releases |
| CI jobs run again | 13 |
| Wait of each pull request | Not measured, since the logs were not kept |

The average holds one extreme case. Version 2.17.8 waited 7 h 46 min for its approval. At a6f6c6c4ce, our merge
command stopped waiting for a release 120 minutes after its run began, so merging was free again from then on, and
the block stands in the sum with 120.

Most repairs do not say what caused the fault. Of 15 repairs between v2.16.0 and v2.17.10, 1 names a cause in a
published release, v2.16.0. Another 2 name causes that stopped a release before it was published, which do not
count. The other 12 name no cause. We found 0 issues with the label "bug".

Running failed jobs again was mostly wasted. Of the 13 repeats, 8 failed again, which cost about 33 minutes of
machine time. 3 passed, which hid a test that fails at random, and 2 were cancelled.

## What we changed

Nothing at the time of the measurement; the change was being built. The same day, decision b8536310 recorded it: a
release may be built from a commit `main` had, and the block was deleted. We know of no later post that gives the
comparison planned here.

## What this does not show

- The 579 minutes are partly an estimate. The records for v2.17.1 to v2.17.5 no longer exist, so we worked out their
  blocks from the release times. Only v2.17.6 to v2.17.10 come from records. Those are ten versions, while the
  figure is given for 9 releases, and we do not know which one is left out.
- We do not know how many pull requests really waited.
- The rate of defects is mostly unknown, with 12 of 15 repairs naming no cause. The agent that wrote this post
  sorted them by reading the commits.
- Three days and a handful of releases cannot show a rare defect.
- The 13 repeats are from all of CI and not only from merging. Who started each was not found out. The main session,
  the agent that hands out the work, reports about 10 more minutes lost to a repeat on #4772, which is not among
  them.

## Details

Where each figure will be read after the change:

| Figure | Source |
|---|---|
| Releases published each day, without trial versions | The list of releases |
| Minutes blocked, and the wait of each pull request from the merge command to the merge | The log of the merge command, which will record each wait and its cause |
| Versions made again | The list of releases and their runs |
| Repeated jobs | The attempts of each CI run |

Rules 1 to 3 ask what a safeguard protects and set no size, which we had learned from [an experiment with a
sandbox](2026-12-20-sandbox-choke-point-and-class-table.md).

## Sources

- A review of the release process at a6f6c6c4ce: how the block works, the table for each release and the sums. It is
  not public.
- The list of releases and the dates of their tags, the search for issues, and the commits from v2.16.0 to v2.17.10.
- The [search for habits that hide faults](2026-12-20-cross-platform-antipattern-audit.md), for the repeated jobs.
- The main session's notes, for #4772. Decision b8536310, for what followed. The merge command at a6f6c6c4ce, for
  the 120 minutes.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-20, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it gave 579 minutes over 9 releases without saying that the versions it names, v2.17.1 to v2.17.10, are ten. It also left out that 2 of the 13 repeated jobs were cancelled, as the post on habits that hide faults shows.
