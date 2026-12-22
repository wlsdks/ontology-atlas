---
title: Three places in three contexts beat one walk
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

# Three places in three contexts beat one walk

## Question

Does it take three separate reviewers to look at a change from three places, or can one
reviewer walk through the same places in turn? On one change, with the answer key fixed
first, one reviewer scored 46.4 of 100, one reviewer walking three places 57.0, and three
contexts with a finisher 70.9. The team cost $12.50 a review against $3.38 and $4.96.

## Why it mattered

A [pilot](2026-12-22-five-ways-to-review-one-change-pilot.md) the same day had favoured
three places over three copies of one brief. Its full mark was counted from the reports it
scored, and each team ran once. It asked for a fixed key, three runs an arm and two judges.

## Method

The change sets up a person's first coding agent. Every arm had the same model, reviewer
brief, repository copy with its commits, and limit of 14 findings.

| Arm | What it is |
|---|---|
| One | One reviewer, the plain task |
| Walk | One context told to go through the change from each place, write each pass down, then finish |
| Team | Three contexts, one place each, then a fresh finisher that reads their reports and opens the code |

The places are the person, time and machines, and whoever gains if the change fails. Each
arm ran three times; no team shared a member with another.

**The key was frozen before these runs**: 51 faults, 88 points, weights of 1 (19 faults),
2 (27) and 3 (5). Two judges marked hidden reports, each in its own order, 1, a half or 0
for each fault. A false claim cost 2 points. Scores average the judges and are shares of
100. The rule was also frozen: ranges that overlap show no difference, and the team is
used only if it stands clear of the walk.

Environment: one Mac, `claude -p` in Claude Code 2.1.355 on Opus 5.6. Reviewers and
finishers ran at effort xhigh, as their brief then said. The snapshot held 12,857 files;
runs ended between 22:26 and 22:52 KST on 2026-12-22.

## Results

| Arm | Three runs | Mean | Mean cost | Minutes |
|---|---|---|---|---|
| One | 43.8, 46.6, 48.9 | 46.4 | $3.38 | 5.2 to 6.4 |
| Walk | 46.6, 61.9, 62.5 | 57.0 | $4.96 | 8.9 to 10.4 |
| Team | 69.6, 70.5, 72.7 | 70.9 | $12.50 | 13.5 to 14.6 |

Team minutes are the slowest member plus the finisher, as if the three start together.

- **The team stands clear of the walk**: its lowest run, 69.6, is above the walk's
  highest, 62.5.
- **The walk does not stand clear of one reviewer.** One of its three runs scored 46.6,
  inside the single reviewer's range. We have no explanation for that run.
- **No judge found a false claim** in any report.
- **Outside the key**, the judges accepted 0 or 1 new fault in a single report, 2 to 4 in
  a walk and 4 or 5 in a team's. These add no points.
- **The judges gave the same mark in 455 of 459 cells.** Before opening the key, both had
  put the same two team reports in their first two places.

The nine reviews cost $62.51, judges excluded.

## What we changed

Commit 6cc06a83f9 adds the formation to the merge skill as its guide on reviewing by
places. It is for one-way changes only, such as a public contract or what an agent may
write, where a missed fault cannot be taken back. Other due reviews keep one reviewer.

## What it does not show

- **One change.** The claim is limited to it: nothing here says the order holds elsewhere.
- **The key leans towards teams.** It was collected from eight earlier reviews of this
  change, some made by teams with these same places. Our record puts 15 to 16 % of the
  earlier pool as found only by such arms.
- **The team spent about 2.5 times the walk's money.** No arm here gave one reviewer that
  budget, or ran three copies without places, so contexts, money and the finisher are not
  separated.
- **Blinding slipped.** Three team reports mentioned "report 1" and the like in six lines.
  They were removed within three minutes of the judges' start; a judge may have seen some.
- **Effort.** The reviewer brief on the branch now says high. That setting was not tested.
- **Half the plan did not run.** A second subject, a product plan, was stopped before any
  report was scored; [its key had been found to pay form](2026-12-22-a-ruler-that-paid-obedience.md).
  The money those runs spent was not recorded.
- The judges are the same model as the reviewers. Load was not measured.

## Sources

- The local experiment archive: `exam-walk.md` (frozen rule), `exam.mjs`, `exam-setup.mjs`,
  `exam-blind.mjs`, `exam-score.mjs`, the frozen key, both judges' marks and the run logs.
  Scores, costs and minutes were recomputed from these.
- The running record, `results.md`: the blinding slip and the 15 to 16 %.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-23): one reviewer sent the places one message at a time scored 63.1 against 70.7 for the team, marked again by new judges, and every due review now goes to the team, no longer only one-way changes [newer post](2026-12-23-one-reviewer-led-place-by-place.md).

Follow-up (2026-12-23): no pair of places kept more than 64.0 points where all three found 73.6, so three stay; the lead now joins their reports and drops nothing, and the finisher, whose report alone scored 70.7 to 70.9 but named a few faults no place had, is added for one-way changes only [newer post](2026-12-23-which-places-a-review-needs.md).
