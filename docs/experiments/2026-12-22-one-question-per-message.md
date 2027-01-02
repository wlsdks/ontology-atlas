---
title: Asking an AI planner again won 18 to 0 on paper and only drew, 6 to 6, as built pages
doc_type: experiment
status: historical
area: harness
id: 2026-12-22-one-question-per-message
date: 2026-12-22
subjects:
  - product-planner
  - product-designer
  - lead messages
method: trial
metrics:
  cases_unseen: 3
  runs_per_arm: 3
  paper_wins_last_vs_first: 18
  paper_losses_last_vs_first: 0
  paper_wins_led_vs_old_brief: 18
  paper_losses_led_vs_old_brief: 0
  paper_wins_places_in_brief_vs_led: 0
  paper_losses_places_in_brief_vs_led: 18
  paper_wins_places_vs_plain_rounds: 11
  paper_losses_places_vs_plain_rounds: 3
  page_wins_last_vs_first: 6
  page_losses_last_vs_first: 6
  page_wins_led_maker_vs_trio: 14
  page_losses_led_maker_vs_trio: 8
  cost_usd_led_plan_mean: 1.91
  cost_usd_old_brief_plan_mean: 1.61
verdict: adopted
links:
  - docs/experiments/2026-12-22-a-ruler-that-paid-obedience.md
  - docs/experiments/2026-12-22-a-design-trio-and-one-maker-draw-level.md
  - docs/experiments/2026-12-22-asking-what-a-plan-takes-for-granted.md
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
  models: "lead: claude-opus-5-6 high; product-planner: claude-opus-5-6 high; maker: claude-opus-5-6 high; judge: claude-opus-5-6 high"
  ci_runner: none
  base_commit: none
---

# Asking an AI planner again won 18 to 0 on paper and only drew, 6 to 6, as built pages

## In short

We wanted to know whether an AI agent that plans a page does better when asked again, one question per message. On
paper it does: a judge that did not know which plan was which preferred the last plan to the first 18 to 0. The same
questions written into its instructions made hardly any difference. Pages built from both plans came out level, 6
to 6. So our judge of plans does not tell which page is kept by a judge in the person's place.

We now ask the questions one by one and keep both plans. Trying both as pages is untested. The test covers three
requests, and every judge was the same model as the planner.

## Why we asked

Each of our AI agents has a file of instructions for its role. We had been adding rules to those files, and
[one such rewrite had shown no gain](2026-12-22-a-ruler-that-paid-obedience.md). This time we tried asking again
instead of writing more. The agent in question plans pages of Ontology Atlas, a desktop app in which people and AI
agents keep one map of a codebase.

## How we tested

We took three requests for pages that nobody here had used for planning before, and ran each variant three times per
request. After its first plan, the planner got three messages in the same session, one at a time. Each asked what the
problem is, seen from another place:

1. The person's own week.
2. The same person six months later.
3. Somebody who sees no problem. Then weigh all of it and write the final plan.

| Variant | What the planner had |
|---|---|
| No instructions | No role instructions; a first plan, then the three messages |
| Plain messages | The same messages without the places |
| Led | Full role instructions, then the three messages |
| Places written down | The three places written into the instructions; one message |
| Old instructions | The instructions of that morning; one message |

The judge of the plans had earlier passed a test of its own, in which it had to turn down plans without substance. It
read each pair of plans in both orders, so 18 judgements are nine pairs. To see whether the mere mention of the places
would win it over, we also gave it plans with empty mentions. They did not sway it in 8 of 8 trials.

For two of the three runs of each request, we then had one page built from the first plan and one from the last, both
plans by the planner without instructions. Another judge took the person's place and used both pages without seeing a
plan. The rules were fixed before each step.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Opus 5.6 at effort high through `claude -p`, on
2026-12-22 from about 22:58 to 23:59 KST. The repository stood at commits 32866cf19a, 970002a38b and b47464a097. We
did not measure the load.

## What we found

### On paper, asking again won every time

Plans written after the three messages beat the first plan and the old instructions in every judgement. They also beat
the plans whose instructions already held the three places. Written into the instructions, the places made hardly any
difference. Each row counts 18 judgements, and "won" means that the plan named first was preferred:

| Judging the plans | Won | Lost | Equal |
|---|---|---|---|
| No instructions: last plan against its first | 18 | 0 | 0 |
| No instructions: last plan against plain messages | 11 | 3 | 4 |
| Led against the old instructions | 18 | 0 | 0 |
| Led against the places written down | 18 | 0 | 0 |
| Places written down against the old instructions | 6 | 4 | 8 |

### As pages, the two plans drew

Two pairs of pages were built for each request, and each pair was judged in both orders. Added up, the last plan won 6
judgements and lost 6, but the requests differ:

| Using the pages: last plan against first | Won | Lost |
|---|---|---|
| A waiting list | 4 | 0 |
| Worktrees and branches | 0 | 4 |
| The side menu | 2 | 2 |

The judge held to its choice in both orders for all six pairs of pages. The second row is about worktrees, which are
separate working copies of one repository. There the page from the last plan checked once, at the start. The page from
the first plan stopped a real edit as it happened, and the judge kept that one.

### One agent, asked again, against three that draft together

We used the same way of asking on sections of a web page. One agent got the job and then up to four more messages, for
about the money of our usual team, in which three agents draft before one builds. It beat the team 10 to 2 on three
new sections. Together with [five earlier sections](2026-12-22-a-design-trio-and-one-maker-draw-level.md), under the
same question to the judge, that is 14 to 8.

### What it costs

A led plan cost $1.91 on average and a plan from the old instructions $1.61. We had first reported about four times
the cost, and that was our mistake. When a session is resumed, the field `total_cost_usd` holds the sum so far, and we
had added up the turns.

## What we changed

- The main session, the agent that talks with the person and hands out work, sends each place as its own message
  (commit 7f9583d690). The places left the written instructions.
- Both plans are kept. When they would make different things, both are tried as small pages. We have not tested that
  step.
- One product designer, asked again in this way, replaces the three agents that drafted together.

## What this does not show

- We do not know whether led plans make better pages. The pages came from the planner without instructions, and none
  was built from a led plan.
- The pages may still differ. Three requests with two pairs of pages each could hide a small difference.
- We did not try one long message that holds all the questions. We only tested the places inside the role's
  instructions.
- We do not know why the single agent beat the team. No single agent had that money without the messages, and only two
  of the eight sections got all four of them. Under an earlier wording of the question, the first five sections went 6
  to 4 to the single agent, and under the later one 4 to 6.
- The messages may not be the only reason why led plans beat those from the old instructions. The two sets of
  instructions differ in other lines too.
- No person judged, and all agents are one model.

## Details

We tried other ways to look deeper, and the plans were judged on paper only.

Asking why five times in a row in place of the three places won 3 pairs and lost 4, with 2 equal. Asking it inside
each place won 1 and lost 2, with 6 equal.

On four practice requests, other formations met a planner that was asked from the three places. A separate agent that
only analysed the problem lost 0 to 14, and so did an analyst and a planner that talked with each other. Three agents
with a planner that decides drew 7 to 7.

On the web page, three agents that name the problem first drew 3 to 3 with the single agent alone, which leaves it
undecided.

## Sources

- The local experiment archive, which is not public: the rules, the script of the led planner, the result files and
  saved turns, the results of the analyst test, the judgements of the pages, and the costs. Counts and mean costs were
  computed again from these.
- The running notes of the experiment, for the corrected cost and the test with empty mentions.
- A related test, in which a fresh reader questions a plan before it runs:
  [asking what a plan takes for granted](2026-12-22-asking-what-a-plan-takes-for-granted.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
