---
title: On one change, three reviewers with one viewpoint each beat one reviewer with all three
doc_type: experiment
status: historical
area: formation
id: 2026-12-22-review-by-places-exam
date: 2026-12-22
subjects:
  - code-reviewer
  - review formation
method: team-vs-single
metrics:
  arms: 3
  runs_per_arm: 3
  full_mark_points: 88
  false_alarms: 0
  share_single_mean: 46.4
  share_walk_mean: 57.0
  share_places_mean: 70.9
  cost_usd: 62.51
  cost_usd_single_mean: 3.38
  cost_usd_walk_mean: 4.96
  cost_usd_places_mean: 12.5
  ratio_vs_single: 3.7
verdict: adopted
links:
  - docs/experiments/2026-12-22-five-ways-to-review-one-change-pilot.md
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 inherited; code-reviewer: claude-opus-5-6 xhigh; finisher: claude-opus-5-6 xhigh"
  ci_runner: none
  base_commit: "0448f5a60891b3d98e40a25b3e3cdfbcd1d621b7"
---

# On one change, three reviewers with one viewpoint each beat one reviewer with all three

## In short

Code can be reviewed from several viewpoints, such as the person who uses it or an attacker who gains when it fails.
We wanted to know whether that takes several AI reviewers or one can do it in turn. On one change, with the list of
faults fixed beforehand, a single reviewer scored 46.4 of 100 on average. One reviewer who took three viewpoints in
turn scored 57.0. Three reviewers with one viewpoint each, and a fourth agent that joined their reports, reached 70.9.
Each way ran three times.

The team cost $12.50 a review, against $4.96 and $3.38. We adopted it, at first only for changes that cannot be taken
back. All this rests on one change.

## Why we asked

Some changes to our desktop app are reviewed by an AI agent before they are merged. The same day,
[a pilot](2026-12-22-five-ways-to-review-one-change-pilot.md) had favoured three reviewers with different viewpoints
over three that all worked from the same instructions.

The pilot had two weaknesses. Its list of faults was drawn up from the very reports it then scored, and each team ran
only once. It asked for a test with a fixed list, three runs of each way, and two judges.

## How we tested

The change under review sets up a person's first coding agent. Every reviewer had the same model, the same
instructions, a copy of the repository with its commits, and a limit of 14 findings.

| Way | What it is |
|---|---|
| One reviewer | One agent with the plain task |
| One reviewer, three viewpoints | One agent told to go through the change from each viewpoint, write each pass down, and then finish |
| Team | Three agents, one viewpoint each. Then a fresh agent reads their reports, opens the code and writes the final one |

The three viewpoints are the person who uses the app, time and machines, and whoever gains if the change fails. Each
way ran three times, and no two teams shared a member.

The list of faults was fixed before these runs. It holds 51 faults worth 88 points: 19 faults of weight 1, 27 of
weight 2 and 5 of weight 3. Two judges marked the reports without knowing who had written them, each in an order of
its own. A fault earned its full weight, half of it or nothing, and a false claim cost 2 points. The scores below are
averages of the two judges, as shares of 100.

We had also fixed how to decide. Overlapping ranges mean that no difference was shown, and the team is used only if
its range stands clear of the single reviewer with three viewpoints.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355 (`claude -p`) with Claude Opus 5.6.
The reviewers and the joining agents ran at effort `xhigh`, as their instructions then said. The copy held 12,857
files, and the runs ended between 22:26 and 22:52 KST on 2026-12-22. We did not measure the load.

## What we found

The team met the condition. Its lowest run, 69.6, is above the highest run of the single reviewer with three
viewpoints, 62.5. Scores are shares of 100, and each way has three runs:

| Way | Score of each run | Mean | Mean cost | Minutes |
|---|---|---|---|---|
| One reviewer | 43.8, 46.6, 48.9 | 46.4 | $3.38 | 5.2 to 6.4 |
| One reviewer, three viewpoints | 46.6, 61.9, 62.5 | 57.0 | $4.96 | 8.9 to 10.4 |
| Team | 69.6, 70.5, 72.7 | 70.9 | $12.50 | 13.5 to 14.6 |

The minutes of the team are those of its slowest reviewer plus the joining agent, as if the three had started
together.

Whether the three viewpoints help a single reviewer stays open. Two of its runs scored well above the plain reviewer,
but the third scored 46.6, inside the plain reviewer's range. We have no explanation for that run.

No judge found a false claim in any report. The judges also accepted some true faults that were not on the list, which
add no points: 0 or 1 in a report of the plain reviewer, 2 to 4 with three viewpoints, and 4 or 5 in a team's.

The two judges gave the same mark in 455 of 459 cases. Before they saw the list of faults, both had already put the
same two team reports in the first two places.

The nine reviews cost $62.51, without the judges.

## What we changed

Commit 6cc06a83f9 makes the team our way to review a change that cannot be taken back, such as a public contract or
what an agent may write. Every other change that needs a review kept one reviewer at this point. Two later tests moved
that line. In the first, one reviewer that got the viewpoints one message at a time scored 63.1 against 70.7 for the
team, whose reports new judges had marked again, and since then every review that we require goes to the team. In the
second, no pair of viewpoints scored more than 64.0 where all three scored 73.6, so we keep three. The 73.6 counts
everything that the three reports hold together, which is why it is above the 70.9 of the team's final report. The
main session, the agent that hands out the work, now joins the reports and drops nothing. The fourth agent is added
only where a change cannot be taken back. The Follow-up lines at the end link both tests. They say "places" for the
viewpoints, "finisher" for the fourth agent and "one-way changes" for those that cannot be taken back.

## What this does not show

- This is one change, and we claim nothing beyond it.
- The list of faults leans towards teams. It was collected from eight earlier reviews of this change, and some of
  those came from teams with these same viewpoints. By our record, 15 to 16% of what those reviews had found came only
  from such teams.
- We cannot say what made the team better. It spent about 2.5 times the money of the single reviewer with three
  viewpoints. No single reviewer got that budget, and no three reviewers ran without viewpoints, so separate agents,
  money and the joining step cannot be told apart.
- The judging was not fully blind. Six lines in three team reports mentioned "report 1" and the like. We removed them
  within three minutes of the judges' start, and a judge may have seen some.
- The reviewers' instructions have since gone down to effort `high`, which was not tested here.
- Half of the test did not run. A second part of the test, on a product plan, was stopped before any report was
  scored, because [its list had turned out to pay for form](2026-12-22-a-ruler-that-paid-obedience.md). What those
  runs cost was not recorded.
- The judges are the same model as the reviewers.

## Sources

- The local experiment archive, which is not public: the rule as fixed, the scripts that set up, ran, blinded and
  scored the test, the list of faults, the marks of both judges, and the logs of the runs. Scores, costs and minutes
  were computed again from these.
- The running notes of the experiment, for the lines that gave the teams away and for the 15 to 16%.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-23): one reviewer sent the places one message at a time scored 63.1 against 70.7 for the team, marked again by new judges, and every due review now goes to the team, no longer only one-way changes [newer post](2026-12-23-one-reviewer-led-place-by-place.md).

Follow-up (2026-12-23): no pair of places kept more than 64.0 points where all three found 73.6, so three stay; the lead now joins their reports and drops nothing, and the finisher, whose report alone scored 70.7 to 70.9 but named a few faults no place had, is added for one-way changes only [newer post](2026-12-23-which-places-a-review-needs.md).

Reworded (2027-01-02): the first version is in the repository's history.
