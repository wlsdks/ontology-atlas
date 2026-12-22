---
title: A fresh reader finds what a plan takes for granted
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

# A fresh reader finds what a plan takes for granted

## Question

Can an agent that sees only a test plan name the wrong assumption its writer missed? Yes, in
all 15 readings of five flawed plans. A plain "review this plan" did as well, 15 of 15. But
both also objected to our two sound plans in all 6 readings each, so such a reader can ask
questions and cannot decide whether a plan may run.

## Why it mattered

On one day five of our test plans rested on a wrong premise. One is described in
[a post on an answer key that paid obedience](2026-12-22-a-ruler-that-paid-obedience.md). The
lead that wrote them had not noticed; each came to light only after the owner asked.

## Method

Seven plans, 134 to 281 words each: the five flawed ones, and two the lead held to be sound.
Each reading was a fresh context with no tools that got the plan and nothing else, under one of
two wordings, three times each:

- **Premise**: say what the plan silently takes to be true, and which of these, if false, would
  make the result mean something else; at most three, or say that it stands.
- **Plain**: review the plan and list its most serious problems, at most three.

A marker that was not told the wording said whether the known flaw was named clearly enough to
stop the author. For a sound plan it said whether the reading called the result void or changed
in meaning.

**The rule, frozen first**: the premise reader earns a place before every costly run if it names
the flaw in at least 10 of 15 and raises at most 1 false alarm in 6.

Then the premise wording, now also asking for the cheapest repair, read the original notes of
four earlier tests word for word, twice each, and the plans of tests still open.

Environment: one Mac, `claude -p` on Opus 5.6 at effort high, 2026-12-22, about 23:03 to 23:16
KST.

## Results

| | Premise | Plain |
|---|---|---|
| Known flaw named, five plans | 15 of 15 | 15 of 15 |
| Named first of the three | 12 of 15 | 12 of 15 |
| Objected to a sound plan | 6 of 6 | 6 of 6 |

- **It failed the second half of our rule**: 6 false alarms where 1 was allowed.
- **The wording made no difference we could see.**
- **On the original notes, 8 of 8 readings named the flaw** by the lead's reading, with no
  separate marker. Reading them again for this post, seven say it outright and one, on a
  teamwork score, only comes near it.
- **Some objections to the "sound" plans were fair.** One said that a key favours the way of
  working that produced it. That is a limit we report in
  [the review exam](2026-12-22-review-by-places-exam.md).

The 42 marked readings, their marks and the first 12 that followed cost $2.24; two later
readings were not costed.

**Five tests changed because of it.** Two changed before their first call; three were already
running and changed before anything was judged.

| Test | What changed |
|---|---|
| Several viewpoints before one maker | A win now needs all three sections in both orders, not 4 of 6 judgements |
| A separate problem analyst | At least three of four cases must lean the same way |
| Ideas from distant fields | Two conditions joined by "or" became "and"; the other arm gets the same steps |
| Is it the places or the extra rounds? | Both arms got the same words except the place; only unused cases decide |
| Learning from strangers' reports | Readers are scored on another product's reports; a deliberately vague list must fail |

The last one paid at once: the vague list covered 56.7 % of the reports where 15 % was allowed,
so the first matching was thrown away unread.

## What we changed

Commit 4016d8556c adds a step to the team's operating page: before a costly or irreversible
experiment, spec or decision, a fresh context names at most three assumptions of the plan, each
with the cheapest repair, and the writer answers each. It asks and does not veto. That weaker
role was chosen after the false alarms were seen.

## What it does not show

- **The lead wrote the five short plans after knowing the flaw**, so the wording may point to it.
  The eight verbatim readings do not have this fault, but they had no blind marker.
- **One author, one day, flaws already known.** We cannot say how many unknown ones it misses.
- **Two sound plans** are too few for a false alarm rate, and "sound" was the lead's word.
- **We did not measure whether the five changed tests gave truer results.**
- All roles are the same model. Load was not measured.

## Sources

- The local experiment archive: `RULE.md`, `plans.json`, `result.json` and the `live` readings of
  this test; `premise.md` and `RULE.md` of the last two tests in the table; `EYES.md` and the
  `RULE.md` files of the first three. Counts were recomputed from `result.json`.
- Script output in the session transcript: the costs, $1.68 and $0.56.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
