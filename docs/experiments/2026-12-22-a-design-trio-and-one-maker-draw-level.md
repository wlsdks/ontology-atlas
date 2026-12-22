---
title: A design trio and one maker draw level
doc_type: experiment
status: historical
area: formation
id: 2026-12-22-a-design-trio-and-one-maker-draw-level
date: 2026-12-22
subjects:
  - product-planner
  - content-designer
  - product-designer
  - design formation
method: team-vs-single
metrics:
  arms: 3
  sections: 5
  judgements: 40
  team_wins_vs_single: 10
  single_wins_vs_team: 10
  team_wins_vs_single_same_budget: 10
  single_same_budget_wins_vs_team: 10
  carried_list_wins: 5
  carried_list_losses: 6
  carried_list_ties: 1
  cost_usd_formation: 47.74
  cost_usd_single: 20.85
  cost_usd_single_same_budget: 48.93
  ratio_vs_single: 2.3
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-a-ruler-that-paid-obedience.md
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 high; product-planner: claude-opus-5-6 high; content-designer: claude-opus-5-6 high; product-designer: claude-opus-5-6 high; single: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "6bc3f7bfc15f3d3e5ca61791caa59a61a67bebf9"
---

# A design trio and one maker draw level

## Question

Does a page section get better when three roles draft it before it is built? We could not show
it. Across two wordings of the judge's question, the team's sections were preferred to one
maker's 10 times and lost 10 times. Against one maker given about the same money it was also
10 to 10. The team cost $47.74 for five sections, one maker $20.85.

## Why it mattered

The team was our set way of drawing pages. It costs more, so it should earn that.

## Method

Five sections of one product web page, one page an arm for each section:

| Arm | What it is |
|---|---|
| Team | A planner, a content designer and a designer draft alone; the designer builds; a fresh critic names up to five faults; the designer finishes |
| One | One agent does the whole job |
| One, same money | That agent's session resumed for two to four more rounds, until it had spent about what the team had |

All had the same material, model and rules.

A blind judge saw two versions of a section as pictures and text, in both orders. It first
had to refuse a hollow copy of a page and call a copy with another accent colour equal; it
did both 6 times of 6. The frozen rule: the team is worth its money if preferred in more than
60 % of decided judgements against **both** others.

The first wording asked which version the judge would rather have met. The same evening
[a test on real readers](2026-12-22-a-ruler-that-paid-obedience.md) showed that asking what
people would do predicts them better. So a second wording asked after which version more of a
hundred developers would try the app. It passed the same 12 checks, and all pairs were judged
again. We had said beforehand that nothing is claimed where the wordings differ.

Environment: one Mac, `claude -p` in Claude Code 2.1.355 on Opus 5.6 at effort high, a
snapshot of 13,308 files, 2026-12-22, ending 23:09 KST.

## Results

| Team against | First wording | Second wording | Together |
|---|---|---|---|
| One | 6 to 4 | 4 to 6 | 10 to 10 |
| One, same money | 4 to 6 | 6 to 4 | 10 to 10 |

**No difference shown.** The two wordings lean opposite ways in both comparisons.

**The section mattered more than the formation.** Of eight judgements a section, the team won
8, 6, 5, 1 and 0. With one page an arm we cannot say whether that is the subject or the luck
of one run.

| Section | Team | One | Ratio | One, same money |
|---|---|---|---|---|
| A | $7.48 | $3.30 | 2.3 | $7.88 |
| B | $10.66 | $3.45 | 3.1 | $11.42 |
| C | $9.91 | $4.51 | 2.2 | $9.63 |
| D | $8.81 | $4.05 | 2.2 | $8.58 |
| E | $10.88 | $5.54 | 2.0 | $11.42 |
| Total | $47.74 | $20.85 | 2.3 | $48.93 |

**A list that carries every draft line did not help.** Of the critic's 25 faults, 11 or
12 had already been answered in a draft. So on three new sections the builder kept one line for each
must-have and warning, saying where it went or why it was dropped. Both versions began from
the same drafts. Pages made with the list were preferred 3 to 3 under the first wording, and 2
to 3 with 1 tie under the second. The rule asked for at least 4 of 6. After the shared drafts
the list version cost $18.85, the other $16.19.

## What we changed

- **The list was not adopted.**
- **We make no claim that the team is better for a page section, or that one maker is.** After
  the first wording we had noted that one mind with the team's money does better. That is
  withdrawn.
- At the time of writing the team's instructions still name the trio for interface work. This
  test did not cover app screens.

## What it does not show

- **Five sections, one page an arm.** Twenty judgements a comparison are five pairs of pages
  seen four times, so only a large, steady advantage could have shown.
- **It does not show that the two are equal.**
- **No person judged.** The judge is the same model as the makers. Its agreement with readers
  was measured on headlines, not pages.
- **The second wording came after the first result was known.** Its reason came from other
  data, but the order should be stated.
- **Two planned checks have no result in the archive**: false claims counted on each page, and
  the share of faults already answered in a draft for the list test.
- Judging costs are not included. Load was not measured.

## Sources

- The local experiment archive: `PICK.md` (frozen rule and second wording), the judgements in
  `pick` and `pick3`, `carried.md`, `carried-2.md`, `costs.jsonl` and the run logs. Tallies and
  costs were recomputed from these; a resumed session reports its cumulative cost.
- The running record, `results.md`.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
