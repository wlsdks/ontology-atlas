---
title: "Releasing without holding main: pre-registration"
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

# Releasing without holding main: pre-registration

## Question

Can Atlas ship several small releases a day without ever freezing main? This
post registers the test before the change lands; it holds a baseline and
rules, no result. Baseline: over v2.17.6 to v2.17.10, a release held main
for 284 min, about 57 min each; 5 of the last 10 versions were cut again.

## Why it mattered

Today a release is admitted only from a tag at main's head, so landing waits
while a release runs, and a failed release is cut again from whatever main
gained since. The owner wants main never frozen.

## Method

**The change, as planned.** Admit any commit on main's first-parent history
whose CI is green, build exactly that commit, and delete the hold that stops
landing during a release. Landing reruns only jobs that failed for
infrastructure reasons (cancelled, no runner), never a failed test or lint.

**Window.** The first 3 UTC days after the change lands, against the
baseline below.

**Metrics and how each is read.**

| Metric | Read from | Baseline |
|---|---|---|
| Releases published per UTC day (stable, not pre-release) | release list | 12-17: 3, 12-18: 3, 12-19: 1, 12-20 to 03:18: 1; tags cut 2, 4, 3, 2; 4 tagged versions never published |
| Minutes main held by a release | landing logs, which will now record every wait and its cause | 284 min over 5 releases (run data); 579 min over 9 (see limits); 234 min on 12-18 and 211 min on 12-19 UTC |
| Merge wait per pull request, landing start to merge | landing logs, which will log each wait and its cause | not measured: landing logs did not persist |
| Versions cut again | release list and runs | 5 of 10 |
| Defects after release, per published release | see the definition below | 1 known in 8 published releases; 12 fix merges unknown; 0 bug issues |
| Job-minutes rerun on deterministic failures | CI run attempts | 13 reruns: 8 red again (about 33 job-minutes), 3 turned a flaky test green |

**Defect after release,** fixed before the window: a later release's `fix`
commit whose body names a cause introduced in an earlier published release,
plus issues labelled bug opened in the window. A fix whose body names no cause
counts as unknown. Baseline, 12-17 to 12-20, on the first-parent history from
v2.16.0 to v2.17.10: 15 fix merges; 1 names a cause in published v2.16.0; 2
name causes that stopped unpublished releases and do not count; 12 name no
cause. The issue search found 0 bug issues.

**Criteria of meaning, not size targets.** Following
[the sandbox post](2026-12-20-sandbox-choke-point-and-class-table.md)'s
lesson:

1. The deleted hold must be shown to protect nothing once a release builds a
   pinned commit: every published release's built tree equals its tagged
   commit's tree.
2. Each added guard must go red when removed: the first-parent check, the
   green-CI check, the "contains the latest stable release" check and the
   workflow-skew refusal each have a test that fails without it.
3. Time and quality not worse: minutes main is held fall to 0; versions cut
   again and defects per release do not rise above the baseline rates.

**Falsifiers.** Any one of these rejects the change:

- A release ships code other than its tagged commit.
- A release is admitted from a commit that is not on main's first-parent
  history, not CI-green, or older than the newest stable release.
- Defects after release, per release, rise above the baseline rate.
- Landing reruns a deterministic failure, or a flaky test turns green by
  rerun without being reported.

**Verdict rule.** Adopted if no falsifier fires and criteria 1–3 hold.
Rejected if a falsifier fires. Inconclusive if fewer than 3 releases ship in
the window, or if unknown fixes keep the defect comparison open.

## Results

Pending: the window has not opened.

## What we changed

Nothing yet; the change is being built.

## What it does not show

- **The 579-minute figure is partly estimated:** for v2.17.1 to v2.17.5 the
  run records no longer exist, so their holds are modelled from release
  times; only v2.17.6 to v2.17.10 come from run data.
- **One baseline outlier dominates:** v2.17.8 waited 7 h 46 min at the
  release approval, and the hold stopped counting at its 120-min cap.
- **How many pull requests actually waited is unknown** for the baseline.
- **The defect baseline is mostly unknown:** 12 of 15 fixes name no cause,
  and classifying the rest was the tech-writer's reading of commit bodies.
- **Three days is short;** a handful of releases cannot show a rare defect.
- **The rerun baseline counts CI-wide reruns,** not only landing's; who
  triggered each was not identified. The lead reports about 10 more minutes
  lost to one rerun on PR #4772 today, outside the measured set.

## Sources

- The release-flow audit at main a6f6c6c4ce: hold model, per-release table,
  totals and the code paths that enforce the hold.
- The release list and tag dates (lead's facts); the bug-issue search and
  the fix merges' bodies from v2.16.0 to v2.17.10 (Git® history).
- [The cross-platform audit](2026-12-20-cross-platform-antipattern-audit.md)
  for the rerun counts; the lead's facts for PR #4772.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT. Git® is a trademark of its owner.
