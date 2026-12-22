---
title: A planner that read strangers' reports
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-a-planner-that-read-strangers-reports
date: 2026-12-22
subjects:
  - product-planner
  - user research
method: trial
metrics:
  arms: 3
  runs_per_arm: 3
  reports_read: 200
  reports_scored: 120
  coverage_pct_own_mean: 20.3
  coverage_pct_read_mean: 27.8
  coverage_pct_places_mean: 34.4
  coverage_pct_vague_first_matcher: 56.7
  coverage_pct_vague_strict_matcher: 0
  reports_without_top_two_own: 8.7
  reports_without_top_two_read: 9.7
  reports_without_top_two_places: 11.3
  cost_usd: 21.65
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-asking-what-a-plan-takes-for-granted.md
  - docs/experiments/2026-12-22-review-by-places-exam.md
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
  models: "lead: claude-opus-5-6 high; product-planner: claude-opus-5-6 high; matcher: claude-opus-5-6 medium"
  ci_runner: none
  base_commit: none
---

# A planner that read strangers' reports

## Question

Does a planner that has read 200 public reports by strangers name other people's troubles better
than one working from its own knowledge? On paper yes: its ten troubles covered 34.4 % of 120 later
reports when three contexts read from different places, 27.8 % when one planner read, and 20.3 %
unread. The first passes our frozen rule. We still did not take it up, because nearly all of the
gain sits in one sentence.

## Why it mattered

Our planner can reason, but it meets no users. If reading what strangers wrote helped, it would
belong before every plan.

## Method

- **Read**: the 200 issue reports with the most reactions on the public GitHub tracker
  anthropics/claude-code, May to October 2026.
- **Scored on**: 120 reports from another tracker, openai/codex, drawn by a fixed seed from 246 with
  at least 4 reactions, all from 1 November 2026 or later, after the model's knowledge ends.

Every arm got the same task: name the ten troubles that people who hand work to coding agents most
want gone, one concrete sentence each. Each ran three times, without web access.

| Arm | What it had |
|---|---|
| Own | Its own knowledge |
| Read | One planner that read the 200 reports |
| Places | Three contexts that read them, from the person's day, six months later, and a doubter's view; a fresh planner read their notes |

A matcher that did not know the arm said, for each of the 120, which sentence named that person's
own trouble, or none. The score is the share covered.

**The rule, frozen first**: strangers help if read or places averages at least 10 points above own,
and stays above it in 95 % of 2,000 redraws of the reports. As a control, a deliberately vague list
("it costs too much") had to stay at 15 % or less.

Environment: one Mac, `claude -p` without tools on Opus 5.6, planners at effort high, matcher at
medium, 2026-12-22, about 23:09 to 23:14 KST.

## Results

**The first matcher failed its control.** The vague list covered 56.7 %, more than any list written
from the planner's own knowledge, so that round was not used. The lists stayed as written. A stricter
matcher asked whether a builder who removed exactly what the sentence says would have removed this
person's trouble. The vague list then covered 0 %.

| Arm | Three runs, % | Mean | Above own in redraws |
|---|---|---|---|
| Own | 20.0, 20.0, 20.8 | 20.3 | |
| Read | 31.7, 30.0, 21.7 | 27.8 | 94.2 % |
| Places | 43.3, 14.2, 45.8 | 34.4 | 100 % |

- **By the rule, places passes** (14.2 points above own) and read does not (7.5).
- **One of the three places runs fell below every own run**, 14.2 against 20.0. The redraws shuffle
  reports, not runs, so they do not see this.
- **One sentence carries the gain.** All three read lists and two of three places lists say that an
  update removed or changed something the person relied on. It alone matched 16 to 27 of the 120.
  No own list has it. Without it, places averages 26.0 reports (21.7 %) and read 16.3 (13.6 %);
  own has 24.3 (20.3 %).
- **Without each list's two broadest sentences the arms nearly meet**: own 8.7 reports, read 9.7 and
  places 11.3 of 120.

It cost $21.65: $13.00 for the lists and the first matching, $1.55 to try the strict matcher and
$7.10 to use it.

## What we changed

**Nothing in the planner's way of working.** This departs from our own frozen rule, and we looked for
the reason after seeing the result. The rule had no test of how the gain is spread over a list. The
next one needs a limit on what one sentence may contribute, and more runs an arm.

Both safeguards, the vague list and scoring on another tracker, came from
[a fresh reader that questioned the plan](2026-12-22-asking-what-a-plan-takes-for-granted.md).

## What it does not show

- **It does not show that reading strangers is useless.** The sentence about updates names a real,
  frequent trouble that the planner's own knowledge missed three times of three. Whether one such
  find is worth the reading was not tested.
- **Three runs an arm**, and the places runs differ by 31.7 points.
- **Dropping sentences is rough.** The matcher named one sentence a report, so some dropped reports
  might have matched another.
- **Coverage is not a better plan.** No plan was written from these lists.
- **Reports with many reactions are not all users**, and nothing here compares the two products.
- Both matchers and the planner are the same model. No person checked the matches. Load was not
  measured.

## Sources

- The local experiment archive: `RULE.md`, `premise.md`, `run.mjs`, `strict.mjs`, `result.json`,
  `result-strict.json` and the raw answers. Coverage and the counts without broad sentences were
  recomputed from the raw answers.
- Script output in the session transcript: the redraws and the costs.
- The public issue trackers named above. No report is quoted.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
