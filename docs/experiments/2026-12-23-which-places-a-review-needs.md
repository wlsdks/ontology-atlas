---
title: Two places are not enough for a review
doc_type: experiment
status: historical
area: formation
id: 2026-12-23-which-places-a-review-needs
date: 2026-12-23
subjects:
  - code-reviewer
  - review formation
  - finisher
method: trial
metrics:
  runs_per_arm: 3
  full_mark_points: 88
  share_pair_person_gainer_mean: 50.1
  share_pair_time_gainer_mean: 58.2
  share_pair_person_time_mean: 64.0
  share_places_union_mean: 73.6
  share_places_finisher_mean: 70.9
  share_places_union_with_finisher_mean: 77.9
  cost_usd_places_union_mean: 8.78
  cost_usd_places_finisher_mean: 12.50
verdict: rejected
links:
  - docs/experiments/2026-12-22-review-by-places-exam.md
  - docs/experiments/2026-12-23-one-reviewer-led-place-by-place.md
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
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 high; code-reviewer: claude-opus-5-6 xhigh; judge: claude-opus-5-6 xhigh"
  ci_runner: none
  base_commit: "0448f5a60891b3d98e40a25b3e3cdfbcd1d621b7"
---

# Two places are not enough for a review

## Question

Our reviews send three reviewers to three places, then a finisher. Can one place go? No: the pair another
test favoured kept 50.1 points where all three found 73.6. Can the finisher go? Less clear: it scored
lower, 70.9, but named some faults none of the three had.

## Why it mattered

A parallel session reviewed four older changes, at effort high:

| Way | Real faults, of 19 | Cost |
|---|---|---|
| One reviewer, main's brief | 8 | $7.91 |
| One reviewer, new brief | 13 | $7.38 |
| Those two together, no places | 13 | $15.29 |
| The person, and whoever gains if it fails | 17 | $14.24 |
| Those two, and time and machines | 17 | $21.44 |
| The three and a finisher | 17 | $30.02 |

No fault was found by time and machines alone. The finisher's report held 16 and kept 2 false claims.

**These figures come from that session's message; we could not recompute them.** All four changes were
picked because a serious fault later showed in them. Each way ran once a change. The 19 are only what these
reviews found and another agent confirmed. The pair was chosen afterwards. That session's own post will be
2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.

## Method

We tried the pair on a change they had not used, that of
[the review exam](2026-12-22-review-by-places-exam.md), with its frozen key of 88 points. Two new blind
judges marked its nine single-place reports, three a place.

A pair scores the better of its two marks for each fault, three places the best of three. The frozen rule:
the pair replaces the three if it reaches 0.95 of their mean and no other pair beats it by over 3 points.

Environment: one Mac, `claude -p` on Opus 5.6 at effort xhigh, marked 2026-12-23, 01:00 to 01:06 KST.

## Results

| Places | Mean of 100 | Three runs |
|---|---|---|
| Person | 39.0 | 35.2, 39.8, 42.0 |
| Time and machines | 48.1 | 42.6, 44.3, 57.4 |
| Whoever gains | 19.0 | 18.2, 19.3, 19.6 |
| Person, whoever gains | 50.1 | 46.6, 50.0, 53.7 |
| Time, whoever gains | 58.2 | 52.8, 54.5, 67.3 |
| Person, time | 64.0 | 60.2, 60.2, 71.6 |
| All three | 73.6 | 70.5, 70.5, 79.8 |

- **The pair is not confirmed**: 0.68 of the three, and another pair beats it by 13.9.
- **The place that found nothing of its own there found the most here.** Which place pays shows only
  afterwards.
- The judges differed in 2 of 459 cells. One saw a false claim in a time report, which would make
  that mean 47.7.

**The finisher.** Its reports on these nine scored 70.9 and, marked again, 70.7. The plain union has 73.6
and costs $8.78 a review, not $12.50. But in two of three runs the finisher named two key faults that no
member had, and all judges agreed; it lost or blurred others. Union and finisher together would reach 77.9.
We checked this only after applying the rule.

## What we changed

- **Three places stay.** The other session withdrew its proposal of two.
- **The lead joins the reports and drops no finding.** The finisher's own report is no longer the review.
- **The finisher stays for a one-way change only**, on top of the three, and what it leaves out is kept.
  Our frozen rule compared totals and would have dropped it everywhere. We departed from it after seeing
  that a lower total had hidden new finds.

## What it does not show

- **How well a lead joins.** A union is the best a joiner can do.
- **Five changes in all.** The two tests used different efforts, high and xhigh.
- **Union and finisher were not marked side by side**, and the finisher was held to 14 findings.
- The key came partly from such reviews.
- Judges are the reviewers' model and could tell a report's place from its subject.

## Sources

- The local experiment archive: `exam-pairs.md` (frozen rule), `pairs-score.mjs`, maps, marks and run
  logs. Scores and costs were recomputed from these.
- The other session's message, for the first table.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
