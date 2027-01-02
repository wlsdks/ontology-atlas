---
title: A design team of three agents beat one agent 10 times and lost 10, at 2.3 times the cost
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

# A design team of three agents beat one agent 10 times and lost 10, at 2.3 times the cost

## In short

We wanted to know whether a section of a web page gets better when three agents draft it before it is built. For
five sections, a judging agent compared the team's version with that of a single agent. It preferred the team 10
times and the single agent 10 times. The team cost $47.74 and the single agent $20.85. A single agent with about as
much money as the team also came out at 10 to 10.

So we could not show that the team earns its price, and we claim no winner. Each way made only one page for each
section, so a small advantage would have stayed hidden, and no person judged.

## Why we asked

AI agents draw and build the pages for our app, Ontology Atlas, which keeps a map of a codebase. At that time, a
team of agents was our fixed way to draw a page. A team costs more than one agent, so it should earn that.

## How we tested

We had five sections of one web page about a product made in three ways. All had the same material, model and rules:

| Way | Who made the section |
|---|---|
| Team | Three agents, for planning, text and design, each write a draft alone. The designer builds the section, a fresh agent names up to five faults, and the designer finishes it |
| One agent | One agent does the whole job |
| One agent, same money | The same agent goes on for two to four more rounds, until it has spent about as much as the team |

A judging agent saw two versions of a section, as pictures and text, without knowing who had made them. It saw each
pair in both orders. Before it was allowed to judge, it had to pass a check: refuse a hollow copy of a page, and
call a copy equal that differed only in its accent colour. It did both 6 times of 6.

The rule was fixed beforehand. The team is worth its money if it is preferred in more than 60% of the decided
judgements, against **both** of the others.

We first asked the judge which version it would rather have met. The same evening,
[a test against real readers](2026-12-22-a-ruler-that-paid-obedience.md) showed that an agent agrees with people
more often when it is asked what people would do. So we wrote a second question: after which version would more of a
hundred developers try the app? With it the judge passed the same 12 checks and judged all pairs again. We had said
beforehand that we would claim nothing where the two questions gave different answers.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, `claude -p` in Claude Code
2.1.355, Opus 5.6 at effort high, and a copy of the repository with 13,308 files. The run was on 22 December 2026
and ended at 23:09 Korean time. We did not measure the load.

## What we found

The team missed the mark of 60% against both others. The two questions also leaned in opposite ways. Each cell gives
the judgements that the team won and lost:

| The team against | First question | Second question | Together |
|---|---|---|---|
| One agent | 6 to 4 | 4 to 6 | 10 to 10 |
| One agent, same money | 4 to 6 | 6 to 4 | 10 to 10 |

The section mattered more than the way it was made. Each section was judged eight times, and the team won 8, 6, 5, 1
and 0 of them. With one page for each way and section, we cannot say whether that comes from the subject or from the
luck of one run.

For all five sections the team cost $47.74 and one agent $20.85, which is 2.3 times as much. In single sections it
was 2.0 to 3.1 times. The agent with the same money spent $48.93.

### Keeping track of every draft line did not help

The fresh agent had named 25 faults in the team's pages, and for 11 or 12 of them a draft had already held the
answer. So on three new sections the designer kept a list. Each must-have and each warning of the drafts got one
line that said where it went, or why it was dropped.

We compared these pages with pages made from the same drafts without the list. To be adopted, the list had to win at
least 4 of 6 judgements. It got 3 to 3 with the first question, and 2 to 3 with one tie with the second. After the
shared drafts, the pages with the list cost $18.85 and the others $16.19.

## What we changed

We did not adopt the list. After the first question we had noted that one agent with the team's money does better,
and we withdrew that.

The instructions of our agents still named the team for interface work when this post was written. The test did not
cover screens of the app.

## What this does not show

- Twenty judgements a comparison are only five pairs of pages, each seen four times. A large and steady advantage
  could have shown, a small one could not.
- It does not show that the team and one agent are equally good.
- No person judged. The judge is the same model as the makers, and its agreement with readers was measured on
  headlines and not on pages.
- We wrote the second question after we knew the first result. The reason came from other data, but the order
  matters.
- Two checks that we had planned left no result in our archive: a count of false claims on each page, and, for the
  list, the share of faults that a draft had already answered.
- The costs leave out the judging.

## Details

What each section cost, without the judging:

| Section | Team | One agent | Ratio | One agent, same money |
|---|---|---|---|---|
| A | $7.48 | $3.30 | 2.3 | $7.88 |
| B | $10.66 | $3.45 | 3.1 | $11.42 |
| C | $9.91 | $4.51 | 2.2 | $9.63 |
| D | $8.81 | $4.05 | 2.2 | $8.58 |
| E | $10.88 | $5.54 | 2.0 | $11.42 |
| Total | $47.74 | $20.85 | 2.3 | $48.93 |

## Sources

- Our local archive of the experiment, which is not public: the rule and the second question, the judgements, the
  two files on the list, the costs and the logs of the runs. We counted the judgements and the costs again from
  these. A run that is resumed reports the cost of all its parts.
- The running record of the results, from the same archive.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
