---
title: Without one of its three viewpoints, our code review fell from 73.6 points to 64.0 or less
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

# Without one of its three viewpoints, our code review fell from 73.6 points to 64.0 or less

## In short

Our code reviews send three AI agents to look at a change, each from its own viewpoint, and a fourth joins their
reports. Another test had suggested that two viewpoints are enough. On a change that it had not used, they were not: the
suggested pair kept 50.1 of 100 points, and all three together had 73.6.

So we keep three. The fourth agent is less clear. Its report scored 70.9, less than the three reports put together,
but named some faults that none of the three had. We keep it for changes that are hard to undo. We tried one change,
with three reviews for each viewpoint.

## Why we asked

When AI agents review a change to our desktop app, Ontology Atlas, they look at it from three sides: the person who
uses it, time and machines (for example something started twice or stopped halfway), and whoever gains when the change
fails, such as an attacker.

A parallel session had reviewed four older changes at effort `high`. It looked as if one of the three viewpoints could
go, because time and machines alone had found nothing that the others had not. The table counts the faults that
another agent confirmed, 19 in all, and the cost for the four changes together:

| Way | Real faults found, of 19 | Cost |
|---|---|---|
| One reviewer, usual instructions | 8 | $7.91 |
| One reviewer, new instructions | 13 | $7.38 |
| Those two together, without viewpoints | 13 | $15.29 |
| The person, and whoever gains | 17 | $14.24 |
| Those two, and time and machines | 17 | $21.44 |
| All three and a fourth who joins their reports | 17 | $30.02 |

The report of the fourth alone held 16 of them, and 2 findings that stayed undecided.

These figures came to us in a message, and we could not compute them again. They also have limits. All
four changes had been picked because a serious fault showed in them later. Each way ran once per change. The 19 are only
what these reviews found and another agent confirmed, and the pair was chosen afterwards. That session has since written
[a post of its own](2026-12-23-what-reviews-find-in-changes-that-shipped-a-defect.md).

## How we tested

We tried the pair on a different change, the one of
[an earlier test](2026-12-22-review-by-places-exam.md). Its list of known faults was fixed then and is worth 88 points.
From that test we had nine reports by single reviewers, three for each viewpoint. Two new judges, which are also AI
agents, marked them without being told which was which.

We did not run new reviews for the pairs. A pair got the better of its two marks for each fault, and all three
viewpoints the best of their three.

The rule was fixed beforehand. The pair replaces the three if it reaches 0.95 of their average, and if no other pair
beats it by more than 3 points. It also covered the fourth agent, by comparing totals. We did not record the exact
wording of that part here.

**Environment.** One Mac with an Apple M5 Pro, `claude -p` on Claude Opus 5.6 at effort `xhigh`. The judges worked on
2026-12-23 from 01:00 to 01:06 KST. We did not record the load.

## What we found

The suggested pair failed both parts of the rule. It reached 0.68 of the three, and another pair beat it by 13.9
points. Scores are out of 100. A row with more than one viewpoint puts together reports that were written apart:

| Viewpoints | Average of 100 | Three runs |
|---|---|---|
| Person | 39.0 | 35.2, 39.8, 42.0 |
| Time and machines | 48.1 | 42.6, 44.3, 57.4 |
| Whoever gains | 19.0 | 18.2, 19.3, 19.6 |
| Person and whoever gains (the suggested pair) | 50.1 | 46.6, 50.0, 53.7 |
| Time and machines, and whoever gains | 58.2 | 52.8, 54.5, 67.3 |
| Person, and time and machines | 64.0 | 60.2, 60.2, 71.6 |
| All three | 73.6 | 70.5, 70.5, 79.8 |

Time and machines had found nothing of its own in the other test. Here it found the most of all. So we cannot tell
beforehand which viewpoint will find the most in a change.

The judges differed in 2 of 459 marks. One of them saw a false claim in a report on time and machines, which would make
that average 47.7.

### The agent that joins the reports

From the earlier test we also had the three reports that a fourth agent had made out of these nine. They had scored 70.9,
and 70.7 when [other judges marked them again](2026-12-23-one-reviewer-led-place-by-place.md). Putting the three reports
side by side scores 73.6 and costs $8.78 a review. With the fourth agent a review costs $12.50.

By points alone, the fourth agent makes a review worse. But in two of three runs it named two known faults that none of
its three reviewers had, and all judges agreed on that. It lost or blurred others. All four reports together would reach
77.9. We looked at this only after we had applied the rule.

## What we changed

- We keep three viewpoints. The other session withdrew its proposal of two.
- The main session, which hands out the work, now joins the reports itself and drops no finding. The report of the fourth
  agent no longer counts as the review.
- The fourth agent stays only for a change that is hard to undo. It comes on top of the three reports, and what it leaves
  out is kept. Our rule compared totals and would have dropped it everywhere. We departed from the rule after we had seen
  that the lower total hid new finds.

## What this does not show

- How well a main session joins three reports. Counting the best mark for each fault is the most that anyone who joins
  them can reach.
- Much beyond these changes. The two tests cover five in all, and they used different efforts, `high` and `xhigh`.
- A direct comparison of the three reports with and without the fourth agent. Nobody marked them side by side, and the
  fourth agent was held to 14 findings.
- A neutral list of faults. It came partly from reviews of this kind.
- An outside view. The judges are the same model as the reviewers, and could tell the viewpoint of a report from its
  subject.

## Sources

- Our local archive of experiments, which is not public: `exam-pairs.md` with the rule, `pairs-score.mjs`, the lists that
  say whose report was whose, the marks and the logs of the runs. We computed scores and costs again from these.
- The message of the other session, for the first table.
- The guide for reviews in commit aa0e4ebfc1, for what each viewpoint asks.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-23, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.

Correction (2027-01-02): it said that the report of the fourth agent in the other test kept 2 false claims. The post of the session that ran that test counts these 2 findings as undecided and not as false.
