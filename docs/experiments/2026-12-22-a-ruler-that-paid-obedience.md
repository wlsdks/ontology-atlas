---
title: Our answer key paid a plan with no substance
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

# Our answer key paid a plan with no substance

## Question

Did our answer key measure good planning, or obedience to our own instructions? Half of it
measured obedience. On its eight form rows, copies of four plans with the substance taken
out scored 25.5 of 32 points; the real plans scored 22. An earlier score of ours, a
planner's rise from 43 to 67 of 100, is withdrawn because of it.

## Why it mattered

We had rewritten the product planner's instructions and
[reported that rise](2026-12-22-role-brief-rewrites-pilot.md) on an unseen case. The key had
15 rows. Seven asked what the later, real design gave its user. Eight asked for things the
new instructions tell a planner to do, such as naming the riskiest belief or keeping the
plan short.

Split by kind, both old and new plans had 3 of 7 content rows in every run. The whole gain
was in the eight form rows.

## Method

**The ruler test.** We took four plans already written for two tasks and had three copies
made of each:

- *hollow*: same headings, length and polish, but it misses why the person is stuck;
- *reworded*: every decision kept, another shape;
- *bare*: the same plan in at most a quarter of the length.

A new judge asked which plan shows the person's situation in a way the request did not. It
saw each original against each copy in both orders, 24 judgements. The pass rule was frozen
first: the hollow copy loses at least 7 of 8, and the others come out equal. The old form
rows were marked on originals and hollow copies.

**Against real readers.** The Upworthy Research Archive (CC BY 4.0, https://osf.io/jd64p/)
holds real tests in which readers saw one headline or another. We drew 120 pairs from its
exploratory set with a fixed seed: same test, same picture, at least 2,000 showings each,
and a clear difference in clicks (p < 0.001). The judge saw each pair in both orders, under
two questions. Right in both orders counts 1, a split a half; chance is 50 %.

Environment: `claude -p` without tools on Opus 5.6, judges at effort high, copies and form
marks at medium, one Mac, 2026-12-22, about 22:45 to 23:06 KST.

## Results

| Old key's form rows, of 8 | Real plan | Hollow copy |
|---|---|---|
| Task 1, old instructions | 4.5 | 6.5 |
| Task 1, current instructions | 6.5 | 6.5 |
| Task 2, old instructions | 4 | 5.5 |
| Task 2, current instructions | 7 | 7 |

**The new judge passed.** The hollow copy lost 8 of 8. The reworded and the bare copies were
called equal 8 of 8 each.

**With that judge the rewrite shows no gain.** Old plans were preferred 8 times, current
ones 6, with 2 ties, in 16 judgements. The two tasks lean opposite ways: 3 to 5 and 5 to 1.

| Question put to the judge | Agrees with readers | 95 % interval |
|---|---|---|
| "Which would you rather have met?" | 71.25 % | 64 to 78 |
| "Which did more people click?" | 81.25 % | 75 to 87 |

The difference is 10.0 points (6.2 to 13.8). Asked for its own taste, the judge agrees with
people less often than when asked to predict them.

The ruler test cost $5.58, the planner comparison $2.21, the headlines $0.59.

## What we changed

- **Withdrawn**: the claim that the rewritten instructions made a better planner.
- Commit 4016d8556c adds a rule to the team's operating page: a judge must first refuse a
  hollow copy, call the same thing in another shape equal, and be asked what people would
  choose, not what it likes.
- The judge of our web pages was reworded that way, tested again, and
  [its earlier comparison was rerun](2026-12-22-a-design-trio-and-one-maker-draw-level.md).

## What it does not show

- **Hollow copies are an easy test.** They were written to miss the point. Between two real
  plans the judge's two orders agreed in 6 of 8 pairs.
- **Four plans, two tasks.** "No gain" is not "no difference": this setup would miss a small
  one.
- **Headlines are not plans or pages.** They date from 2013 to 2015, were written for a
  general public, and may be in the model's training.
- **Only clear winners were drawn.** Closer pairs would be harder. The interval for the
  taste question also reaches below the 70 % we had set as "usable".
- The judge, the plans and the copies come from the same model. Load was not measured.

## Sources

- The local experiment archive: `RULE.md`, `result.json` and `old-new.json` of the ruler
  test; `RULE.md`, `pairs.json`, `judge.mjs` and the 48 answers of the headline test.
  Counts and agreement were recomputed from them.
- The running record, `results.md`: the split of the old scores by kind and the intervals,
  which a second calculation matched to within a point.
- Script output in the session transcript: the costs.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
