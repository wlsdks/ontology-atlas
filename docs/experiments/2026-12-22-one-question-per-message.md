---
title: Asked again, a planner wins on paper, not in use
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

# Asked again, a planner wins on paper, not in use

## Question

Does a planner do better when asked again, one question per message? On paper, clearly:
its last plan was preferred to its first 18 to 0. As working pages built from those plans, no: 6 to 6.
So the gain is one on paper, and our paper judge does not tell which plan makes the page a person
keeps. The same questions written into its brief did nothing even on paper.

## Why it mattered

We had been adding rules to agents' instructions, and
[one such rewrite had shown no gain](2026-12-22-a-ruler-that-paid-obedience.md).

## Method

Three requests nobody here had planned with, three runs an arm. After the first plan the same session
got three messages, one at a time, each asking what the problem is from another place:

1. the person's own week;
2. the same person six months later;
3. somebody who sees no problem; then weigh all of it and write the final plan.

| Arm | What it had |
|---|---|
| Bare | No role instructions; first plan, then the three messages |
| Plain rounds | The same messages with the place taken out |
| Led | A full brief, then the three messages |
| Places in the brief | The three places written into the brief; one message |
| Old brief | That morning's brief on the main branch; one message |

A blind judge that had passed our ruler test read plans in both orders: 18 judgements are nine pairs. Empty mentions of the places did not sway it in 8 of 8 trials.

For two runs of each request, a page was built from the bare arm's first plan and one from its last. A
judge in the person's place used both without seeing a plan. Rules were frozen before each step.

Environment: one Mac, `claude -p` on Opus 5.6 at effort high, 2026-12-22, about 22:58 to 23:59 KST,
on the repository as of commits 32866cf19a, 970002a38b and b47464a097.

## Results

| On paper | Won | Lost | Equal |
|---|---|---|---|
| Bare, last plan against its first | 18 | 0 | 0 |
| Bare, last plan against plain rounds | 11 | 3 | 4 |
| Led against the old brief | 18 | 0 | 0 |
| Led against places in the brief | 18 | 0 | 0 |
| Places in the brief against the old brief | 6 | 4 | 8 |

| As pages, last plan against first | Won | Lost |
|---|---|---|
| Waiting list | 4 | 0 |
| Worktrees and branches | 0 | 4 |
| Navigation rail | 2 | 2 |

Both orders agreed in all six pairs of pages. Where the last plan lost, it checked once, at the start;
the first plan's page stopped a real edit as it happened.

**Other ways to dig, on paper:**

- *Five whys* instead of the places: 3 pairs to 4, 2 equal; inside each place: 1 to 2, 6 equal.
- On four practice requests, against the planner asked from the places: a separate problem analyst
  lost 0 to 14, analyst and planner talking 0 to 14; three contexts and a deciding planner drew 7 to 7.

**One maker on web page sections.** One session got the job, then up to four messages, for about a
design trio's money. It beat the trio 10 to 2 on three new sections.
With [five earlier ones](2026-12-22-a-design-trio-and-one-maker-draw-level.md), under the same
question, it is 14 to 8. Three contexts naming the problem first drew 3 to 3 with the maker alone: undecided.

**Cost, and our mistake.** A led plan cost $1.91 on average, one from the old brief $1.61. We first
reported about four times the cost. That was wrong: `total_cost_usd` of a resumed session is
cumulative, and we had added up the turns.

## What we changed

- The lead sends each place as its own message (commit 7f9583d690); the places left the brief.
- Both plans are kept, and tried as small pages when they would make different things. That step is
  untested.
- One led product designer replaces the design trio.

## What it does not show

- **That led plans make better pages.** The pages came from the bare arm; none from a led plan.
- **Three requests, two pairs of pages each.** A difference may be hidden.
- **What one long message would do.** Only the brief was tested.
- **That messages are why the maker beat the trio.** No maker had that money without them, and only two
  of eight sections got all four messages. An earlier wording of the question had the first five
  sections 6 to 4 for the maker, not 4 to 6.
- The led arm's brief differed from the old one in other lines too. All roles are one model; no person
  judged. Load was not measured.

## Sources

- The local experiment archive: `RULE.md`, `WHY.md`, `SHIP.md`, `led.mjs`, the result files and saved
  turns; `result.json` of the analyst test; `EYES.md`, the page judgements and `costs.jsonl`. Counts
  and mean costs were recomputed from these.
- The running record, `results.md`: the cost correction and the padding test.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
