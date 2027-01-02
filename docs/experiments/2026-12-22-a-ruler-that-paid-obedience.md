---
title: On half of our answer key, hollow plans scored 25.5 of 32 points and real ones 22
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-a-ruler-that-paid-obedience
date: 2026-12-22
subjects:
  - product-planner
  - judges
  - answer keys
method: trial
metrics:
  judge_calls: 24
  hollow_copies_refused: 8
  reworded_copies_called_equal: 8
  bare_copies_called_equal: 8
  form_points_full: 32
  form_points_original: 22
  form_points_hollow: 25.5
  planner_old_wins: 8
  planner_new_wins: 6
  planner_ties: 2
  reader_tests: 120
  agreement_own_taste_pct: 71.25
  agreement_predict_people_pct: 81.25
  cost_usd: 8.38
verdict: adopted
links:
  - docs/experiments/2026-12-22-role-brief-rewrites-pilot.md
  - https://osf.io/jd64p/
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 high; copy-writer: claude-opus-5-6 medium; key-marker: claude-opus-5-6 medium"
  ci_runner: none
  base_commit: none
---

# On half of our answer key, hollow plans scored 25.5 of 32 points and real ones 22

## In short

We had new instructions for the agent that plans our features, and an answer key said that its plans had improved
from 43 to 67 of 100. Then we checked the key. We took the substance out of four plans and kept their form. On the
half of the key that asks about form, these hollow plans scored 25.5 of 32 points and the real ones 22.

That half measured obedience to our own instructions, so we withdrew the improvement. A judge now has to refuse a
hollow copy before we use it. Hollow copies are an easy test, though, and ours covered only four plans for two
tasks.

## Why we asked

The agent in question decides what our app needs and writes the plan for it. We had rewritten its instructions and
[reported the improvement](2026-12-22-role-brief-rewrites-pilot.md) on a case that it had not seen before.

The answer key for that case had 15 rows. Seven asked what the real design, made later, gave its user. The other
eight asked for things that the new instructions tell the agent to do, such as naming the riskiest belief or keeping
the plan short. When we split the scores by kind, the old and the new plans both had 3 of the 7 rows on content, in
every run. The whole gain was in the eight rows on form. We had to find out whether those rows measure good
planning, or only that the agent did as it was told.

## How we tested

### Plans without substance

We took four plans that had been written for two tasks, and had three copies made of each:

- a **hollow** one, with the same headings, length and polish, that misses why the person is stuck;
- a **reworded** one, with every decision kept in another shape;
- a **bare** one, the same plan in at most a quarter of the length.

We marked the eight rows on form for the real plans and the hollow copies.

We also tried a new judge. It was asked which of two plans shows something about the person's situation that the
request did not say. It saw each plan against each of its copies in both orders, which makes 24 judgements. We fixed
the mark beforehand: the hollow copy has to lose at least 7 of 8, and the other two have to come out equal.

### Headlines that had been tested on real readers

The Upworthy Research Archive holds tests in which readers saw one of two headlines. We drew 120 pairs from its
exploratory set with a fixed seed. Both headlines of a pair came from one test and had the same picture, each had
been shown at least 2,000 times, and the clicks clearly differed (p < 0.001).

The judge saw each pair in both orders, under two questions: which headline it would rather have met, and which one
more people clicked. A pair counts as 1 if both orders are right and as a half if one is. Chance is 50%.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, `claude -p` without tools on Opus
5.6. The judges ran at effort high, the copies and the marks for form at medium. The run was on 22 December 2026,
from about 22:45 to 23:06 Korean time. We did not measure the load.

## What we found

No hollow copy scored below its real plan on the rows about form, and two scored higher. Each row of the key gives
one point:

| Plan | Real, of 8 | Hollow copy, of 8 |
|---|---|---|
| Task 1, old instructions | 4.5 | 6.5 |
| Task 1, current instructions | 6.5 | 6.5 |
| Task 2, old instructions | 4 | 5.5 |
| Task 2, current instructions | 7 | 7 |
| Total, of 32 | 22 | 25.5 |

The new judge met its mark. The hollow copies lost 8 of 8, and the reworded and the bare ones were each called equal
8 of 8 times.

With this judge, the new instructions show no gain. In 16 judgements it preferred the old plans 8 times and the
current ones 6 times, with 2 ties. The two tasks leaned in opposite ways: the old plans lost one by 3 to 5 and won
the other by 5 to 1.

### Asked to predict people, the judge agreed with them more often

Asked for its own taste, the judge agreed with real readers less often than when it had to predict them:

| Question to the judge | Agrees with readers | 95% interval |
|---|---|---|
| Which would you rather have met? | 71.25% | 64 to 78 |
| Which did more people click? | 81.25% | 75 to 87 |

The difference is 10.0 points (6.2 to 13.8). We had set 70% as "usable". Both questions reached that, but the
interval of the first also covers values below it.

## What we changed

We withdrew the claim that the new instructions made a better planner.

Our working rules for agents now say that a judge must refuse a hollow copy first, must call the same thing in
another shape equal, and must be asked what people would choose and not what it likes (commit 4016d8556c). We
reworded the judge of our web pages in this way, tested it again, and
[repeated its earlier comparison](2026-12-22-a-design-trio-and-one-maker-draw-level.md).

## What this does not show

- The hollow copies were written to miss the point, which makes them easy to refuse. Between two real plans, the
  judge's two orders agreed in 6 of 8 pairs.
- Four plans for two tasks are few. That we saw no gain does not mean there is no difference, since this test would
  miss a small one.
- Headlines are neither plans nor pages. These are from 2013 to 2015, were written for a general public, and may
  have been in the model's training.
- We drew only pairs with a clear winner. Closer pairs would be harder.
- The judge, the plans and the copies come from the same model.

## Details

The test with the copies cost $5.58, the comparison of old and current plans $2.21 and the headlines $0.59.

## Sources

- Our local archive of the experiment, which is not public: for each of the two tests its rule and its results, the
  120 pairs, and the 48 answers about headlines. We counted the results again from these.
- The running record of the results: the old scores split by kind, and the intervals. A second calculation matched
  the intervals to within a point.
- The output of the scripts in the transcript of the session: the costs.
- The Upworthy Research Archive (CC BY 4.0), https://osf.io/jd64p/.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
