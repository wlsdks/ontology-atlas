---
title: One led reviewer does not match three places
doc_type: experiment
status: historical
area: formation
id: 2026-12-23-one-reviewer-led-place-by-place
date: 2026-12-23
subjects:
  - code-reviewer
  - review formation
  - lead messages
method: team-vs-single
metrics:
  arms: 3
  runs_per_arm: 3
  full_mark_points: 88
  share_led_mean: 63.1
  share_walk_mean: 57.6
  share_places_mean: 70.7
  cost_usd_led_mean: 10.03
  cost_usd_places_mean: 12.50
verdict: rejected
links:
  - docs/experiments/2026-12-22-review-by-places-exam.md
  - docs/experiments/2026-12-22-one-question-per-message.md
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

# One led reviewer does not match three places

## Question

Can one reviewer, sent three places to look from one message at a time, replace three reviewers and a
finisher? No: it scored 63.1 of 100, the team 70.7. Our frozen rule still gave it every due review
outside one-way changes. **We departed from that after seeing the marks**: those reviews now go to the
team too. The rule had not weighed cost and time.

## Why it mattered

[A planner had gained](2026-12-22-one-question-per-message.md) only when each place came as its own
message. In [the review exam](2026-12-22-review-by-places-exam.md) the lone reviewer had been told all
three places in one.

## Method

Change, key (88 points), reviewer brief, effort and limit of 14 findings are that exam's. The led
reviewer got four messages: the plain task, the person, time and machines, then whoever gains if the
change fails.

Two new judges marked its three reports, hidden among the six older ones. The rule, frozen first:

- the older means must come out within 4 points of before, or nothing is read;
- led replaces the team if it reaches 0.95 of the team's mean or their ranges overlap;
- led takes every other due review if its lowest run beats the plain reviewer's highest, 48.9.

Environment: one Mac, `claude -p` on Opus 5.6, reviewers and judges at effort xhigh, 2026-12-22 23:35 to
2026-12-23 00:06 KST.

## Results

| Arm | Three runs | Mean | Mean cost | Minutes |
|---|---|---|---|---|
| One reviewer, one message | 46.6, 62.5, 63.6 | 57.6 | $4.96 | 9 to 10 |
| One reviewer, led | 61.4, 61.9, 65.9 | 63.1 | $10.03 | 22 to 23 |
| Three places and a finisher | 69.6, 69.9, 72.7 | 70.7 | $12.50 | 14 to 15 |

- **The ruler held.** The older means were 57.0 and 70.9. The judges agreed in 448 of 459 cells.
- **Led does not replace the team**: 63.1 is 0.89 of 70.7, and the ranges do not touch.
- **Led passes the line for other reviews**: 61.4 against 48.9.
- **Messages helped less than for a plan**: the led and one-message ranges overlap.
- **Both judges, before opening the key, put all three led reports among the lower four of nine**, below
  two of the one-message reports.
- **In its favour**: outside the key the judges accepted 4 to 9 new faults in a led report and 4 to 6 in a
  team's. These add no points. One judge alone found a false claim, in a led report.

## What we changed

Commit aa0e4ebfc1 gives every due review to the team. It passes the same line, costs $2.47 more and
takes about 8 minutes less.

## What it does not show

- **One change, three runs an arm.** The departure is a judgement, not a result.
- **The key leans towards places**: it came partly from earlier reviews made that way.
- **Effort.** Reviewers ran at xhigh; their brief now says high.
- The plain reviewer was not marked again.
- The judges are the reviewers' model; no person read the reports. Load was not measured.

## Sources

- The local experiment archive: `exam-led.md` (frozen rule), `exam-led.mjs`, `led-score.mjs`, the letter
  maps, marks and rankings. Scores were recomputed from the marks; minutes come from file times.
- Script output in the session transcript: a run's cost is its last message's figure ($9.82, $10.53,
  $9.73), because a resumed session reports a running total.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
