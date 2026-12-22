---
title: Three places beat three copies in one review pilot
doc_type: experiment
status: historical
area: formation
id: 2026-12-22-five-ways-to-review-one-change-pilot
date: 2026-12-22
subjects:
  - code-reviewer
  - review formation
  - agent protocol draft 1
method: team-vs-single
metrics:
  arms: 5
  reports_judged: 8
  pool_faults: 33
  full_mark_points: 61
  false_alarms: 0
  share_single_median: 34
  share_single_with_page_mean: 37
  share_copies: 46
  share_places: 66
  share_protocol: 74
  cost_usd: 33.01
  cost_usd_single_median: 2.87
  cost_usd_copies: 11.56
  cost_usd_places: 10.81
  cost_usd_protocol: 13.21
  faults_missed_by_all: 4
verdict: inconclusive
links:
  - docs/experiments/2026-12-19-team-vs-single-round-2.md
  - docs/experiments/2026-12-22-role-brief-rewrites-pilot.md
  - https://github.com/wlsdks/ontology-atlas/pull/4790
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 high; code-reviewer: claude-opus-5-6 xhigh; finisher: claude-opus-5-6 xhigh"
  ci_runner: none
  base_commit: "f7067861e250c91bb2ba301117487eaee7848beb"
---

# Three places beat three copies in one review pilot

## Question

If one reviewer is not enough, what should three do? On one change nobody had
prepared for, three reviewers each given a different place to stand, plus a
finisher, reached 40.5 of 61 points. Three copies of one brief with the same
finisher reached 28 at about the same cost. Single reviewers reached 19 to 22. Each
team ran once, and the 61 points were counted afterwards from these same reports.

## Why it mattered

Earlier trials left as many faults with a team as with one agent. The owner asked for
ways of working that suit agents rather than copy people.

## Method

The change brings a folder of personal notes into the app (pull request 4790). No
brief had been written from it. All arms used one model and one reviewer brief.

| Arm | What it is | Reports | Findings allowed |
|---|---|---|---|
| Single | One reviewer | 3 | 10 |
| Single with a page | The same, told how to look before judging | 2 | 10 |
| Copies | The three singles' reports, then a fresh finisher | 1 | 14 |
| Places | The person, the thing through time, whoever gains if it fails; then a finisher | 1 | 14 |
| Protocol | The same three, resumed to trade claims and answer each with evidence, then a finisher | 1 | 14 |

**The full mark was not fixed beforehand.** Only the formula was, before any report
arrived: weight 1 to 3 a fault, minus 2 for each false claim. The faults were then
collected from the eight reports and from later repairs, and confirmed in the code by
one judge: 33 faults, 61 points. This favours these eight, and a new arm would have
moved the mark. The judge first ranked the hidden reports.

Environment: one Mac, Claude Code 2.1.355, a snapshot of 12,827 files, 2026-12-22,
21:19 to 21:34 KST. Tool versions were read afterwards.

## Results

| Report | Points of 61 | Share of 100 | Findings returned | Blind rank | Cost |
|---|---|---|---|---|---|
| Single 1 | 22 | 36 | 8 | 7 | $3.15 |
| Single 2 | 21 | 34 | 10 | 5 | $2.87 |
| Single 3 | 19 | 31 | 8 | 8 | $2.42 |
| With a page 1 | 22 | 36 | 10 | 4 | $2.52 |
| With a page 2 | 23 | 38 | 10 | 6 | $2.72 |
| Copies | 28 | 46 | 12 | 3 | $11.56 |
| Places | 40.5 | 66 | 14 | 1 | $10.81 |
| Protocol | 45 | 74 | 12 | 2 | $13.21 |

- **Places led copies by 12.5 points for $0.75 less.** Length does not explain all of
  it: copies returned 12 findings, the protocol also 12.
- **The protocol's extra 4.5 points are only a lead.** One run each, and the judge had
  preferred the plain team before scoring.
- **The page on how to look added about 2 points**, within the spread of the singles.
- **No report** held a claim found false.
- **One uncommon finding came only from places and protocol**: a notes folder may hold
  agent instruction files, which are copied in under their live names, where a later
  agent may load them as orders. That loading is inferred.
- **Nobody found four faults that were repaired later**: a read failure during the copy,
  a redirected folder on Windows, the dialog's layout, and a guide that opened by
  itself. Three of the four need the running app or another system.

A resumed run reports its cumulative cost, so the protocol's figure counts each member
once. All arms together cost $33.01, since some shared their first reports.

## What we changed

Nothing yet. A second unseen change is running with one limit of 14 findings for every
arm, and with a single reviewer given a budget like the team's.

**What must come next.** The 33 faults are now frozen as one subject of a fixed exam,
100 points, where a new true fault is counted apart and never added. Places must beat
copies and a single reviewer there over three runs an arm, scored by two judges, with
ranges that do not overlap. These eight reports made the key, so they do not count.

## What it does not show

- **One run for each team, one change, one judge**, the same model as the reviewers.
- **The full mark was made from the runs it scores.** Weights and the merging of claims
  are the judge's.
- **The singles could return 10 findings, the finishers 14.** Two singles stopped at 8.
- **Nobody had the diff.** The snapshot had no commits, so every reviewer read whole
  files, and the judge's copy of the diff was empty. All arms shared this.
- A single reviewer spent about a quarter of a team's budget.
- Load was not measured.

## Sources

- The experiment archive: run logs, tasks, protocol text, rubric, the judge's ranking and
  fault table, from which the points were recomputed.
- The judge's report, in the session transcript.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
