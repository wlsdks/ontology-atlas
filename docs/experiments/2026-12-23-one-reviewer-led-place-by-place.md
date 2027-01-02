---
title: One code reviewer, led through three viewpoints, scored 63.1 where a team scored 70.7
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

# One code reviewer, led through three viewpoints, scored 63.1 where a team scored 70.7

## In short

When a change is hard to take back, three AI agents review it here, each from its own viewpoint, and a fourth joins
their reports. We wanted to know whether one reviewer can replace them if it gets the viewpoints one message at a time.
On one change, with three runs each, it could not: it scored 63.1 of 100 on average and the team 70.7.

By the rule we had fixed beforehand, the single reviewer still qualified for all our other required reviews. We departed
from that after we had seen the scores. The team now does those too, for $2.47 more a review and about 8 minutes less.
That step is a judgement and not a result.

## Why we asked

AI agents write and review the code of our desktop app, Ontology Atlas. In [an earlier
test](2026-12-22-review-by-places-exam.md), three reviewers and a fourth had scored higher than one reviewer who was
told all three viewpoints in one message.

[Another test](2026-12-22-one-question-per-message.md) gave us a reason to try again. An agent that plans features had
improved only when each viewpoint came as a message of its own. We did not know whether the same holds for a reviewer.

## How we tested

We used the change, the list of its known faults, the instructions, the effort setting and the limit of 14 findings of the
earlier test. The list is worth 88 points, and scores are shares of 100.

The reviewer, which we call the led reviewer, got four messages in one conversation. The first held the plain task.
The next three each asked it to look again from one viewpoint:

- the person who uses the change;
- time and machines, for example something started twice or stopped halfway;
- whoever gains if the change fails, such as an attacker.

It ran three times. Two new judges, which are also AI agents, marked its three reports, which were hidden among the
six older ones.

We had fixed three rules before the runs:

- The average scores of the older reports must come out within 4 points of the earlier test. Otherwise we read nothing
  from the new scores.
- The led reviewer replaces the team if it reaches 0.95 of the team's average, or if their ranges overlap.
- It takes over the other required reviews if its lowest run beats 48.9, the highest run of a reviewer with the plain
  task alone.

**Environment.** One Mac with an Apple M5 Pro, `claude -p` on Claude Opus 5.6, reviewers and judges at effort `xhigh`,
from 2026-12-22 23:35 to 2026-12-23 00:06 KST. We did not measure the load.

## What we found

The led reviewer did not reach the team. Its average is 0.89 of the team's, and its best run stays below the team's
lowest. Scores are out of 100, and cost and minutes are for one review:

| Who reviewed | Three runs | Average | Average cost | Minutes |
|---|---|---|---|---|
| One reviewer, all viewpoints in one message | 46.6, 62.5, 63.6 | 57.6 | $4.96 | 9 to 10 |
| One reviewer, one message for each viewpoint | 61.4, 61.9, 65.9 | 63.1 | $10.03 | 22 to 23 |
| Three reviewers and a fourth who joins their reports | 69.6, 69.9, 72.7 | 70.7 | $12.50 | 14 to 15 |

The scoring itself held. In the earlier test the two older ways had averaged 57.0 and 70.9, and the new judges came
within the 4 points. They agreed in 448 of 459 marks.

The led reviewer did meet the third rule, because its lowest run of 61.4 is above 48.9. Whether the separate messages
helped is less clear. Its range overlaps with that of the reviewer who got everything in one message.

Before the judges opened the list of known faults, each ranked the nine reports. Both placed all three led reports among
the lower four, below two of the reports that came from one message.

One count speaks for the led reviewer. Outside the list, the judges accepted 4 to 9 new faults in each of its reports
and 4 to 6 in each of the team's. These add no points. One judge alone found a false claim, and it was in a led report.

## What we changed

Every review that we require now goes to the team (commit aa0e4ebfc1). Before, the team took only changes that are
hard to take back. The team passes the third rule as well, scored higher and finished sooner, but it costs more. Our
rules had said nothing about cost or time, so we weighed these ourselves, after we had seen the scores.

## What this does not show

- Whether the order holds for another change. This was one change, with three runs for each way.
- A neutral comparison. The list of known faults came partly from earlier reviews that had used these viewpoints, so it
  leans towards them.
- How it goes at the effort setting we use now. The reviewers ran at `xhigh`, and their instructions have since been
  changed to `high`.
- Fresh scores for the reviewer with the plain task. Its 48.9 comes from the earlier test and was not marked again.
- An outside view. The judges are the same model as the reviewers, and no person read the reports.

## Sources

- Our local archive of experiments, which is not public: `exam-led.md` with the rules, `exam-led.mjs`, `led-score.mjs`,
  the lists that say whose report was whose, the marks and the rankings. We computed the scores again from the marks. The
  minutes come from file times.
- Script output in the transcript of the session, also not public. The led runs cost $9.82, $10.53 and $9.73.
  Each is the figure of the last message, because a continued session reports a running total.
- The guide for reviews as commit aa0e4ebfc1 left it, for what each viewpoint asks.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-23, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
