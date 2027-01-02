---
title: Three reviewers with different viewpoints scored 40.5 of 61 points, three alike 28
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

# Three reviewers with different viewpoints scored 40.5 of 61 points, three alike 28

## In short

We wanted to know what three AI reviewers should do when one is not enough. On one code change, three reviewers that
each took a different viewpoint reached 40.5 of 61 points together. Three that had all got the same instructions
reached 28, at about the same cost. A single reviewer reached 19 to 22. When the three with different viewpoints
also answered each other, they reached 45, but that cost more, and the judge ranked their report second.

We have changed nothing yet. Each team ran only once, on one change. We also counted the 61 points afterwards, from
the very reports that they score, which favours these reports.

## Why we asked

AI agents review changes to our app, Ontology Atlas. Earlier trials had left as many bugs with a team as with one
agent. The maintainer asked for ways of working that suit agents, and that do not copy how people work.

## How we tested

The change lets a person bring a folder of personal notes into the app (pull request 4790). None of our instructions
had been written with this change in mind. All reviewers used the same model and the same basic instructions:

| Way | Who reviewed | Reports | Findings allowed |
|---|---|---|---|
| One reviewer | One agent | 3 | 10 |
| One reviewer with a guide | The same, with a page on how to look before judging | 2 | 10 |
| Three alike | The three reports of the single reviewers, which a fresh agent merged | 1 | 14 |
| Three viewpoints | One took the view of the person on the screen, one followed the import when it is run twice, stopped halfway or resumed, and one took the side of an attacker, who gains if it fails. A fresh agent merged their reports | 1 | 14 |
| Three viewpoints that talk | The same three went on, exchanged their claims and answered each with evidence. A fresh agent merged the result | 1 | 14 |

The full mark was not fixed beforehand, only the formula: 1 to 3 points for each bug by its weight, and minus 2 for
each false claim. When the eight reports were in, one judging agent collected the bugs from them and from later
repairs and confirmed each in the code. That gave 33 bugs worth 61 points. Before that, it had ranked the reports
without knowing where they came from.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, Claude Code 2.1.355 on
`claude-opus-5-6`, and a copy of the repository with 12,827 files. The runs took place on 22 December 2026 from
21:19 to 21:34 Korean time. We read the tool versions afterwards and did not measure the load.

## What we found

The three viewpoints led the three alike by 12.5 points and cost $0.75 less. Rank 1 is the report that the judge,
before scoring, liked best:

| Report | Points of 61 | Share, % | Findings | Rank by the judge | Cost |
|---|---|---|---|---|---|
| One reviewer, first | 22 | 36 | 8 | 7 | $3.15 |
| One reviewer, second | 21 | 34 | 10 | 5 | $2.87 |
| One reviewer, third | 19 | 31 | 8 | 8 | $2.42 |
| With a guide, first | 22 | 36 | 10 | 4 | $2.52 |
| With a guide, second | 23 | 38 | 10 | 6 | $2.72 |
| Three alike | 28 | 46 | 12 | 3 | $11.56 |
| Three viewpoints | 40.5 | 66 | 14 | 1 | $10.81 |
| Three viewpoints that talk | 45 | 74 | 12 | 2 | $13.21 |

A longer report does not explain all of the lead. The three that talked returned 12 findings, as many as the three
alike, and scored 45 points.

Whether the talking itself helps is open. It brought 4.5 points more in one run each, and the judge had put the team
without the talking first. The guide brought about 2 points, which is within the spread of the single reviewers. No
report held a claim that turned out false.

One uncommon finding came only from the two teams with viewpoints. A folder of notes can hold files with
instructions for AI agents. The app copies them under their own names, and an agent that works there later may take
them for orders. That last step is a conclusion and was not tried.

Nobody found four bugs that were repaired later: a read that fails during the copy, a redirected folder on Windows,
the layout of the dialog, and a guide that opened by itself. Three of the four can only be seen in the running app
or on another system.

## What we changed

Nothing so far. When this post was written, we were testing a second change that the reviewers had not seen. There
every way may return 14 findings, and a single reviewer gets about as much money as a team.

The 33 bugs are now one subject of a fixed exam, with 100 points. A new true bug is counted apart there and never
added. To count as better, the viewpoints must beat three alike and a single reviewer. Each way runs three times,
two judges score the runs, and the lowest score of the viewpoints must lie above the highest of the others. The
eight reports of this post do not count, because the answer key was made from them.

## What this does not show

- Each team ran once, on one change, with one judge that is the same model as the reviewers.
- The full mark came from the runs that it scores, and another report would have moved it. The judge alone set the
  weights and decided which claims are the same.
- A single reviewer could return 10 findings and a team 14, though two of the single ones stopped at 8.
- A single reviewer spent about a quarter of what a team spent.
- Nobody saw which lines had changed. The copy of the repository had no commits, so every reviewer read whole files,
  and the list of changes that the judge got was empty. This was the same for all.

## Details

All of it cost $33.01. That is less than the sum of the table, because some ways shared their first reports. A run
that goes on reports the cost of all its parts, so the figure for the three that talk counts each of them once.

## Sources

- Our local archive of the experiment, which is not public: the logs, the tasks, the text that told the three how to
  talk, the formula, and the judge's ranking and table of bugs. We counted the points again from that table.
- The judge's report, in the transcript of the session.
- The instructions that the three viewpoints got, in the same transcript.
- Pull request 4790: the change that was reviewed.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
