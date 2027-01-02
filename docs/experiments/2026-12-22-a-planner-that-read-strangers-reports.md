---
title: A planner that read 200 user reports scored higher, but nearly all from one sentence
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

# A planner that read 200 user reports scored higher, but nearly all from one sentence

## In short

An agent plans our features, and it never meets a user. We wanted to know whether it names other people's troubles
better after it has read 200 public reports by strangers. Its lists of ten troubles covered 20.3% of 120 later
reports without the reading, 27.8% when one planner had read them, and 34.4% when three copies had read them from
different viewpoints.

The last figure passed the rule we had set beforehand. We still changed nothing, because nearly all of the gain
comes from a single sentence, which our rule did not guard against. Each way ran only three times, and one of the
three runs with three copies fell below every run without reading.

## Why we asked

The planning agent can reason about what people need, but it has nobody to ask. If it helps to read what strangers
wrote, that should happen before every plan.

## How we tested

Every planner got the same task: name the ten troubles that people who hand work to coding agents most want gone, in
one concrete sentence each. Each way ran three times, without access to the web:

| Way | What the planner had |
|---|---|
| Own knowledge | Nothing else |
| One reader | It read the 200 reports itself |
| Three readers | Three copies read the reports, each from another viewpoint: the person's day, six months later, and someone who doubts. A fresh planner then read their notes |

The 200 reports were the ones with the most reactions on the public issue tracker of Claude Code
(anthropics/claude-code), from May to October 2026. We scored the lists on another tracker, the one of Codex
(openai/codex). There we drew 120 of the 246 reports with at least 4 reactions, by a fixed seed. All were from 1
November 2026 or later, after the model's knowledge ends.

For each of the 120 reports, a matching agent said which of the ten sentences named that person's own trouble, or
that none did. It did not know how the list had been made. The score is the share of reports that a list covers.

We fixed the rule beforehand. Reading helps if one of the two ways with reading averages at least 10 points more
than own knowledge, and stays above it in 95% of 2,000 random redraws of the reports. As a check of the matching
agent, a list of deliberately vague sentences, such as that it costs too much, had to stay at 15% or less.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, `claude -p` without tools on Opus
5.6. The planners ran at effort high and the matching at medium, on 22 December 2026 from about 23:09 to 23:14
Korean time. We did not measure the load.

## What we found

The first matching failed its check. The vague list covered 56.7% of the reports, more than any list written from
own knowledge, so we threw that matching away and kept the lists. A stricter one asked whether somebody who removed
exactly what the sentence says would have removed this person's trouble. With that the vague list covered 0%, and
the three ways came out as follows. The figures are shares of the 120 reports, and the last column says in how many
of the 2,000 redraws the way stayed ahead:

| Way | The three runs, % | Mean, % | Above own knowledge in the redraws |
|---|---|---|---|
| Own knowledge | 20.0, 20.0, 20.8 | 20.3 | |
| One reader | 31.7, 30.0, 21.7 | 27.8 | 94.2% |
| Three readers | 43.3, 14.2, 45.8 | 34.4 | 100% |

Three readers pass the rule, with 14.2 points more than own knowledge (from the means before rounding). One reader
does not, with 7.5 points. Yet one of the three runs with three readers got 14.2%, below every run without reading.
The redraws change the reports and not the runs, so they do not show this.

### One sentence carries the gain

All three lists by one reader, and two of the three lists by three readers, say that an update removed or changed
something the person relied on. That sentence alone matched 16 to 27 of the 120 reports. No list from own knowledge
has it. Without it, three readers are barely ahead of own knowledge, and one reader falls below it:

| Way | Reports covered without that sentence, mean of 120 | Share |
|---|---|---|
| Own knowledge, which never had it | 24.3 | 20.3% |
| One reader | 16.3 | 13.6% |
| Three readers | 26.0 | 21.7% |

When we took the two broadest sentences out of every list, the three ways nearly met: 8.7 reports for own knowledge,
9.7 for one reader and 11.3 for three.

## What we changed

Nothing in the way the planning agent works. That departs from our own rule, and we looked for the reason only after
we had seen the result. The rule had no test of how the gain is spread over a list. The next one needs a limit on
what one sentence may contribute, and more runs for each way.

Both safeguards, the vague list and the scoring on another tracker, came from
[a fresh reader that questioned the plan](2026-12-22-asking-what-a-plan-takes-for-granted.md).

## What this does not show

- It does not show that reading strangers is useless. The sentence about updates names a real and frequent trouble
  that the planner's own knowledge missed three times of three. Whether one such find is worth the reading, we did
  not test.
- Each way ran three times, and the runs with three readers lie 31.7 points apart.
- Taking sentences out is rough. The matching named one sentence for each report, so some of the reports that we
  dropped might have matched another.
- A list that covers more reports is not yet a better plan. No plan was written from these lists.
- Reports with many reactions do not stand for all users, and nothing here compares the two products.
- The planners and the matching agents are the same model, and no person checked the matches.

## Details

All of it cost $21.65: $13.00 for the lists and the first matching, $1.55 to try the strict matching and $7.10 to
use it.

## Sources

- Our local archive of the experiment, which is not public: the rule, the questions put to the plan, the scripts,
  both results and the raw answers. We counted the coverage, and the figures without the broad sentences, again from
  the raw answers.
- The output of the scripts in the transcript of the session: the redraws and the costs.
- The two public issue trackers named above. This post quotes no report.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
