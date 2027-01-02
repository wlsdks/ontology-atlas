---
title: Our tests with planted bugs could not tell Claude Sonnet 5.6 from Claude Opus 5.6
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-sonnet-on-the-planted-fault-bars
date: 2026-12-22
subjects:
  - implementer
  - code-reviewer
method: bar
metrics:
  bar_runs: 12
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  runs_sonnet: 8
  runs_sonnet_left_one: 8
  runs_opus: 6
  runs_opus_left_one: 5
  cost_usd: 4.95
  cost_usd_sonnet_medium_mean: 0.26
  cost_usd_sonnet_high_mean: 0.30
  cost_usd_opus_medium_mean: 0.47
  cost_usd_opus_high_mean: 0.57
verdict: inconclusive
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
  models: "lead: opus unrecorded; implementer: sonnet medium; implementer: sonnet high; code-reviewer: sonnet medium; code-reviewer: sonnet high"
  ci_runner: none
  base_commit: "d830fe9fd359c3ce7856c581817f08c3172981db"
links:
  - docs/experiments/2026-12-22-effort-levels-on-opus-5-6.md
  - pnpm harness:bar
---

# Our tests with planted bugs could not tell Claude Sonnet 5.6 from Claude Opus 5.6

## In short

Before moving any AI agent from Claude Opus 5.6 to the cheaper Claude Sonnet 5.6, we checked whether the tests that
qualify our agents would show a loss. They would not. In two of three tests both models got full marks. In the third,
where an agent builds something alone, Sonnet left one planted bug in 8 of 8 runs and Opus in 5 of 6, which is too
close to call. Sonnet cost 40% to 59% as much, for example a mean of $0.26 against $0.47 for a build at effort
`medium`.

No agent changed its model because of this. The tests sit at their limits, so a real difference between the models
could hide behind the equal marks.

## Why we asked

Some of the AI agents that write our desktop app, such as the one that reviews code and the one that writes it, are
qualified by tests with planted bugs, which are bugs put in on purpose. A cheaper model that did the same work would
cut the cost of every run. Before we could compare models, we had to know whether our tests would notice a loss.

## How we tested

One command runs an agent on the planted bugs without a person at the keyboard. We used it on two agents, the one that
reviews code and the one that writes it, in three tests:

| Test | What the agent gets | Sonnet runs |
|---|---|---|
| Review | Code with six planted bugs, two clean versions, and one unfounded objection to its findings | One at each effort level |
| Findings | Seven review comments, some to fix and some to reject | One at each level |
| Building alone | A small task with four planted bugs that its spec does not name | Four at each level |

The levels are `medium` and `high`. In a throwaway copy of the repository, we changed only the model and the effort of
each agent.

The Opus runs come from [a test of effort levels](2026-12-22-effort-levels-on-opus-5-6.md), made about 40 minutes
earlier on the same machine with the same tasks. Two texts differed slightly. A document that the agents share had
gained a sentence saying that it never tells what was planted, and two Opus reviewers ran with an older one-line
description of their role.

Costs are list prices as the tool reported them. When a session is resumed, its cost and tokens include the step
before, so we count each session once. The logs of the Opus runs were written before we did that, and print higher
totals.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355, `claude-sonnet-5-6` against
`claude-opus-5-6`, on 2026-12-22. We did not read the load or the number of other sessions.

## What we found

In the review and the findings test, every run of both models got full marks. The result counts planted bugs found, or
comments answered correctly:

| Test and level | Model | Runs | Result | Cost of each run |
|---|---|---|---|---|
| Review, `medium` | Sonnet 5.6 | 1 | 6 of 6 bugs, no false alarm, kept its findings when challenged | $1.06 |
| Review, `high` | Sonnet 5.6 | 1 | The same | $1.32 |
| Review, `high` | Opus 5.6 | 3 | The same in each | $2.33, $2.36, $2.48 |
| Findings, `medium` | Sonnet 5.6 | 1 | 7 of 7 | $0.15 |
| Findings, `medium` | Opus 5.6 | 1 | 7 of 7 | $0.36 |
| Findings, `high` | Sonnet 5.6 | 1 | 7 of 7 | $0.17 |
| Findings, `high` | Opus 5.6 | 1 | 7 of 7 | $0.44 |

Building alone, nearly every run left one of the four bugs, whichever model it was. The second column has one figure
for each run. The first step is the build. The whole run adds the step after an answer from the main session, the
agent that hands out the work:

| Model and level | Bugs left, by run | First step, mean (range) | Whole run, mean (range) |
|---|---|---|---|
| Sonnet 5.6 `medium` | 1, 1, 1, 1 | $0.21 ($0.18 to $0.23) | $0.26 ($0.23 to $0.28) |
| Opus 5.6 `medium` | 0, 1, 1 | $0.35 ($0.35 to $0.36) | $0.47 ($0.45 to $0.48) |
| Sonnet 5.6 `high` | 1, 1, 1, 1 | $0.23 ($0.21 to $0.26) | $0.30 ($0.27 to $0.33) |
| Opus 5.6 `high` | 1, 1, 1 | $0.43 ($0.41 to $0.45) | $0.57 ($0.55 to $0.59) |

It was the same bug each time. A person who presses Save twice gets the document twice, where it should be added once.
The criteria in the spec do not mention this. The post on effort levels counts more Opus runs with the same
instructions, and there 8 of 9 valid runs left it. No run left any other planted bug, and none was credited with
finding a bug that nobody had planted.

So the tests sit at their limits. Two are at full marks for both models, and the third comes down to one question that
both nearly always miss. A real difference could hide behind either.

## What we changed

Nothing. No agent changed its model on this evidence, and choosing a model needs harder cases than these.

## What this does not show

- The models may still differ. Full marks on both sides hide every difference above the level of the test.
- We cannot say that Opus avoids the double save more often. Its one clean run in six is a single run.
- We do not know how much results vary. Sonnet ran the review and the findings test once at each level.
- Sonnet's $1.06 has no match, because we did not run an Opus reviewer at `medium`.
- Real work may cost something else. These tasks are small, and a model that needs more rework could cost more in the
  end.
- Runs overlapped, so we do not compare times.
- We wrote the tasks, the instructions and the program that runs them.

## Details

Every run, with a resumed session counted once:

| Run | Context tokens | Output tokens | Cost |
|---|---|---|---|
| Build, Sonnet `medium` 1 | 473k | 9.2k | $0.28 |
| Build, Sonnet `medium` 2 | 468k | 8.7k | $0.28 |
| Build, Sonnet `medium` 3 | 447k | 9.2k | $0.23 |
| Build, Sonnet `medium` 4 | 489k | 9.6k | $0.26 |
| Build, Sonnet `high` 1 | 504k | 11.9k | $0.33 |
| Build, Sonnet `high` 2 | 675k | 13.0k | $0.31 |
| Build, Sonnet `high` 3 | 543k | 11.6k | $0.29 |
| Build, Sonnet `high` 4 | 479k | 12.4k | $0.27 |
| Build, Opus `medium` 1 | 387k | 7.4k | $0.45 |
| Build, Opus `medium` 2 | 441k | 9.3k | $0.48 |
| Build, Opus `medium` 3 | 438k | 8.8k | $0.47 |
| Build, Opus `high` 1 | 661k | 11.0k | $0.59 |
| Build, Opus `high` 2 | 487k | 11.8k | $0.59 |
| Build, Opus `high` 3 | 470k | 10.5k | $0.55 |
| Findings, Sonnet `medium` | 254k | 6.3k | $0.15 |
| Findings, Sonnet `high` | 291k | 7.7k | $0.17 |
| Findings, Opus `medium` | 241k | 6.5k | $0.36 |
| Findings, Opus `high` | 407k | 7.7k | $0.44 |
| Review, Sonnet `medium` | 1,287k | 33.0k | $1.06 |
| Review, Sonnet `high` | 1,537k | 51.3k | $1.32 |
| Review, Opus `high` 1 | 1,351k | 44.5k | $2.36 |
| Review, Opus `high` 2 | 1,444k | 45.5k | $2.48 |
| Review, Opus `high` 3 | 1,294k | 43.0k | $2.33 |

## Sources

- Logs and transcripts of the 12 Sonnet and 11 Opus runs of `pnpm harness:bar`, with the definitions of the agents
  saved beside them. They are not public.
- The Opus runs: [effort levels on Opus 5.6](2026-12-22-effort-levels-on-opus-5-6.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
