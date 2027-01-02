---
title: A fresh agent named the flaw in 15 of 15 readings of bad plans, but faulted good ones too
doc_type: experiment
status: historical
area: harness
id: 2026-12-22-asking-what-a-plan-takes-for-granted
date: 2026-12-22
subjects:
  - test plans
  - premise questioner
method: trial
metrics:
  plans_flawed: 5
  plans_sound: 2
  runs_per_arm: 3
  readings_flawed_per_arm: 15
  premise_named_premise_wording: 15
  premise_named_plain_wording: 15
  premise_named_first_premise_wording: 12
  false_alarms: 6
  false_alarms_plain_wording: 6
  verbatim_readings: 8
  verbatim_premise_named: 8
  tests_changed: 5
  cost_usd: 2.24
verdict: adopted
links:
  - docs/experiments/2026-12-22-a-ruler-that-paid-obedience.md
  - docs/experiments/2026-12-22-review-by-places-exam.md
  - docs/experiments/2026-12-22-a-design-trio-and-one-maker-draw-level.md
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
  models: "lead: claude-opus-5-6 high; questioner: claude-opus-5-6 high; marker: claude-opus-5-6 high"
  ci_runner: none
  base_commit: none
---

# A fresh agent named the flaw in 15 of 15 readings of bad plans, but faulted good ones too

## In short

Five of our test plans rested on a wrong assumption that their writer had not noticed. We wanted to know whether an
agent that sees only the plan would name it. It did, in all 15 readings of the five plans. A plain request to review
the plan did just as well.

Both ways of asking also objected to the two plans that we held to be sound, in 6 of 6 readings each. So a fresh
reader now puts questions to every costly plan, and it cannot stop one. We wrote the five plans down in short form
when we already knew their flaws, so the wording may have pointed to them.

## Why we asked

We build our app with AI agents, and we run small experiments to see what makes those agents better. On one day,
five of the plans for such tests turned out to rest on a wrong assumption. One of them took for granted that its
answer key measured good planning, and
[half of that key measured obedience](2026-12-22-a-ruler-that-paid-obedience.md). The main session, the agent that
talks with the person and hands out the work, had written the plans and noticed nothing. Each flaw came to light
only after the maintainer had asked.

## How we tested

We took seven plans of 134 to 281 words: the five with a known flaw, and two that the main session held to be sound.
Each reading was done by a fresh agent without tools, which got the plan and nothing else. There were two ways to
ask, three readings each for every plan:

| Request | What it asked for |
|---|---|
| For assumptions | What does the plan silently take to be true, and which of that, if false, would make the result mean something else? At most three, or say that the plan stands |
| Plain | Review the plan and list its most serious problems, at most three |

Another agent marked the readings and was not told which request had been used. For a flawed plan, it said whether
the known flaw was named clearly enough to stop the writer. For a sound one, it said whether the reading called the
result void or changed in meaning.

We had fixed the rule beforehand. A reader that looks for assumptions earns a place before every costly run if it
names the flaw in at least 10 of 15 readings and raises at most 1 false alarm in 6.

After that, we gave the first request to the original notes of four earlier tests, word for word, twice each. Here
it also asked for the cheapest repair. We also gave this request the plans of tests that were still open.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, `claude -p` on Opus 5.6 at effort
high, on 22 December 2026 from about 23:03 to 23:16 Korean time. We did not measure the load.

## What we found

The reader met the first half of our rule and failed the second, with 6 false alarms where 1 was allowed. How we
asked made no difference that we could see. The table counts readings:

| | For assumptions | Plain |
|---|---|---|
| Named the known flaw of a flawed plan | 15 of 15 | 15 of 15 |
| Named it first of the three | 12 of 15 | 12 of 15 |
| Objected to a sound plan | 6 of 6 | 6 of 6 |

Some of the objections to the "sound" plans were fair. One said that an answer key favours the way of working that
produced it, which is a limit that we report ourselves in
[the test of reviews](2026-12-22-review-by-places-exam.md).

On the original notes, 8 of 8 readings named the flaw. That is the judgement of the main session, without a separate
marker. When we read them again for this post, seven said it outright, and one, on how a team was scored, only came
near it.

### Five tests changed

Two of them changed before their first run. The other three were already running and changed before anything was
judged:

| What the test compares | What changed after the questions |
|---|---|
| Several viewpoints before one agent builds | To win, it must now be preferred in all three sections and in both orders, where 4 of 6 judgements had been enough |
| A separate agent that analyses the problem | At least three of four cases must lean the same way |
| Ideas from distant fields | To win, distant ideas must now meet both of two conditions, where one had been enough, and the ideas from close to the problem get the same steps |
| Whether different viewpoints help, or only the extra rounds | Both ways get the same words except for the viewpoint, and only unused cases decide |
| Learning from strangers' reports | The lists are scored on the reports about another product, and a deliberately vague list must fail |

The last change proved its worth at once. The vague list covered 56.7% of the reports where at most 15% was allowed,
so we threw that matching away.

## What we changed

Our working rules for agents have a new step (commit 4016d8556c). Before an experiment, a spec or a decision that is
costly or cannot be taken back, a fresh agent names at most three assumptions of the plan, each with the cheapest
repair, and the writer answers each one. It asks and has no veto. We chose this weaker role after we had seen the
false alarms.

## What this does not show

- The main session wrote the five short plans when it already knew the flaws, so their wording may point to them.
  The eight readings of original notes do not have this fault, but nobody marked them blind.
- All plans come from one author and one day, and their flaws were known. We cannot say how many unknown ones such a
  reader misses.
- Two sound plans are too few for a rate of false alarms, and it was the main session that called them sound.
- We did not measure whether the five changed tests gave truer results.
- The writer, the readers and the marker are all the same model.

## Details

The 42 marked readings, their marks and the first 12 readings after them cost $2.24 ($1.68 and $0.56). Two later
readings are not in that figure.

## Sources

- Our local archive of the experiment, which is not public: the rule, the seven plans, the results, the readings of
  the open plans, and the rules of the five tests in the table. We counted the results again from it.
- The output of the scripts in the transcript of the session: the costs.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
