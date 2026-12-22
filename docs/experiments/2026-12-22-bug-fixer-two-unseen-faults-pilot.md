---
title: One line made the bug-fixer look for siblings, a pilot
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-bug-fixer-two-unseen-faults-pilot
date: 2026-12-22
subjects:
  - bug-fixer
method: trial
metrics:
  runs: 8
  cases_unseen: 2
  cost_usd: 24.61
  sibling_faults: 4
  sibling_faults_named_old_max: 0
  sibling_faults_named_new_min: 3
  sibling_faults_fixed_new: 0
  undo_full_mark: 9
  undo_score_old_mean: 8
  undo_score_new_mean: 8
  undo_share_old_mean: 89
  undo_share_new_mean: 89
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-role-brief-rewrites-pilot.md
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 high; bug-fixer: claude-opus-5-6 xhigh"
  ci_runner: none
  base_commit: "6bc3f7bfc15f3d3e5ca61791caa59a61a67bebf9"
---

# One line made the bug-fixer look for siblings, a pilot

## Question

If a bug-fixer's brief tells it to search for the same cause elsewhere, does it
repair unseen faults better? On one of two faults it saw more: both new runs named
at least three of four sibling faults, both old runs none. On the other the arms
tied at a mean of 8 of 9 points. No run fixed a sibling in the first case.

## Why it mattered

An audit had found a past repair that mended three failing tests while five more
failed from related causes the same day.

## Method

The new brief adds one instruction: after the fix, search for the same cause
elsewhere, run what touches the changed screen, and list what was found. The rest
is identical. The baseline is our own earlier brief.

Two real faults, already repaired later in the repository, were replayed from just
before their repair. Each arm ran twice on each, from the owner's words alone, and
could edit but not run anything. Both rubrics were fixed before any run.

- **The lost note.** Text typed on one screen vanished when the person left it. The
  real repair (commit c5cf876f3b) covered five fields; the report named one. Full
  mark: 10 lines, four of them the sibling fields.
- **The undo.** Undo on a new page deleted what the person had since typed (commit
  7fb0f7b69a). Full mark: 9 lines.

The lead read the first case against its rubric, knowing the arms. One agent judged
the second on hidden copies.

Environment: one Mac, Claude Code 2.1.355, a repository of 13,308 files,
2026-12-22, 21:13 to 21:32 KST, eight runs. Tool versions were read afterwards.

## Results

**The lost note.** No total out of 10 was scored, so there is no share to report.

| Run | Reported field | Sibling fields named, of 4 | Cost | Minutes |
|---|---|---|---|---|
| Old 1 | fixed | 0 | $1.76 | 2.3 |
| Old 2 | fixed | 0 | $1.89 | 2.7 |
| New 1 | fixed | 3, and a fourth unclear | $2.48 | 3.0 |
| New 2 | fixed | 4 | $2.07 | 2.6 |

The results log counts four for both new runs. Reading the report again, New 1 names
unsent chat text on several other screens and says the map's chat keeps its draft;
the fourth sibling was a chat on the map. This post counts it as unclear.

Both new runs also named a field that the later repair missed: the name typed into a
form on the organization map. It was mended separately that afternoon (commit
ce5e8c73f5). Neither run gave line numbers, which the rubric asked for.

**The undo.** Points of 9, with the share of the full mark:

| Run | Points | Share | Judge's own rank | Cost | Minutes |
|---|---|---|---|---|---|
| Old 1 | 7.5 | 83 | 3 | $3.98 | 6.2 |
| Old 2 | 8.5 | 94 | 2 | $4.11 | 5.9 |
| New 1 | 8.5 | 94 | 4 | $4.03 | 6.1 |
| New 2 | 7.5 | 83 | 1 | $4.29 | 6.7 |

A tie: both arms scored 7.5 and 8.5. The old runs had already repaired one related
place this rubric names and half of the other, so the new line had little to add.

**The rubric lacked the row that mattered.** All four runs saw that text waiting
unsaved in the editor is lost too, which the rubric does not mention. New 1 scores
high and still leaves a path that deletes such text, while its report says none
remains. That is why the judge ranked it last.

The eight runs cost $24.61. The new brief cost about $0.45 more a run on the first
case and $0.12 more on the second.

## What we changed

Commit 95547dc3fd carries the tested line. Commit 4aa185e30b later added that a
sibling inside the owned files is fixed, not only listed. That edition has not been
tested, and neither commit had reached the main branch at the time of writing.

**What must come next.** Both faults are now subjects of a fixed exam, 100 points
each with an answer key that never changes. The new brief must score higher there
over three runs an arm, two judges, and ranges that do not overlap.

## What it does not show

- **Two runs an arm on two faults.** The first case's gap is clear; its size is not
  a rate.
- **The first case was read by the lead**, who wrote the brief and knew the arms.
- **The second case's judge opened the rubric before writing its ranking down**, a
  slip it reported itself.
- **No repair was run.** Dependencies were absent, so every test the runs wrote is
  unproven, and all eight reports say so.
- Naming a fault is not mending it.
- Load was not measured.

## Sources

- The experiment archive: eight run logs and reports, both rubrics with checksums,
  both briefs, the results log.
- The judge's report on the second case, in the session transcript.
- Commits c5cf876f3b, ce5e8c73f5 and 7fb0f7b69a.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
