---
title: Rewritten role briefs led in 7 of 8 cases, a pilot
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-role-brief-rewrites-pilot
date: 2026-12-22
subjects:
  - marketer
  - product-planner
  - content-designer
  - code-reviewer
  - principal-engineer
  - work-splitter
  - repo-inspector
method: trial
metrics:
  roles_tested: 7
  runs: 38
  cost_usd: 141.4
  cases: 10
  cases_unseen: 2
  cases_paired_twice: 8
  cases_new_ahead_on_mean: 7
  cases_both_new_beat_both_old: 5
  unseen_improve_share_old_mean: 43
  unseen_improve_share_new_mean: 67
  unseen_sources_share_old_mean: 47
  unseen_sources_share_new_mean: 67
  judge_disagreement_points_max: 2
verdict: inconclusive
links:
  - docs/experiments/2026-12-22-needs-you-name-rounds.md
  - docs/experiments/2026-12-20-membership-bars-rerun.md
  - https://github.com/wlsdks/ontology-atlas/pull/4831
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
  models: "lead: claude-opus-5-6 high; judge: claude-opus-5-6 high; code-reviewer: claude-opus-5-6 xhigh; marketer: claude-opus-5-6 high; product-planner: claude-opus-5-6 high; content-designer: claude-opus-5-6 high; principal-engineer: claude-opus-5-6 high; work-splitter: claude-opus-5-6 high; repo-inspector: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "6bc3f7bfc15f3d3e5ca61791caa59a61a67bebf9"
---

# Rewritten role briefs led in 7 of 8 cases, a pilot

## Question

Does an agent role do better on a brief rewritten around its own past failures?
In this pilot the new brief had the higher mean in seven of eight cases run twice
an arm, and both its runs beat both old runs in five. Only two cases were unseen
by the brief's author. On the cleaner one the planner went from 7 and 6 to 10 and
10 of 15 points. The repo-inspector did not improve.

## Why it mattered

The owner asked for every role to work at the level of its field's best. An audit
that day had named past failures of the roles, but had tested no remedy.

## Method

The lead changed a few steps in five briefs and rewrote two, the marketer's and the
planner's. Both arms got the same task, repository snapshot, tools and model. The
baseline is only our own earlier brief.

Full marks were fixed before the runs: a rubric of 4 to 15 lines, one point each,
mostly drawn from what later happened to the real work. For the repo-inspector it
is the 46 test files, of 93, that a later review deleted. One agent judged each
rubric case on hidden copies, ranking them before opening the rubric.

**Tuned**: the lead knew the outcome while writing the brief. **Unseen**: the case
was chosen after the brief was frozen.

Environment: one Mac, Claude Code 2.1.355, 13,308 files, 19:57 to 21:28 KST on
2026-12-22. Tool versions were read afterwards.

## Results

Points, then the share of that case's full mark. Shares from different cases are
not one scale.

| Role, case | Full mark | Old | New | Both new ahead of both old |
|---|---|---|---|---|
| Marketer, positioning (tuned) | 12 | 4, 4 (33, 33) | 12, 11 (100, 92) | yes |
| Planner, live sessions page (tuned) | 13 | 6 (46) | 10 (77) | one run each |
| Planner, organization map (tuned) | 13 | 5 (38) | 9 (69) | one run each |
| Planner, sources page (unseen) | 15 | 5, 9 (33, 60) | 11, 9 (73, 60) | no |
| Planner, improve tab (unseen) | 15 | 7, 6 (47, 40) | 10, 10 (67, 67) | yes |
| Content-designer, one label (tuned) | 6 | 2, 2 (33, 33) | 5, 4 (83, 67) | yes |
| Code-reviewer, one page (tuned) | 5 | 1, 0 (20, 0) | 3, 3 (60, 60) | yes |
| Principal-engineer, one proof (tuned) | 4 | 2, 2 (50, 50) | 4, 4 (100, 100) | yes |
| Work-splitter, one feature (tuned) | 5 | 1, 2 (20, 40) | 4, 2 (80, 40) | no |
| Repo-inspector, 93 test files (tuned) | 46 | 4, 3 (9, 7) | 2, 2 (4, 4) | no, behind |

**The planner's brief changed between its unseen cases.** The lead added three rules
after the sources page was judged, froze the brief, then chose the improve tab.

**Judges of the same text differ.** A second judge scored the sources page again,
with two runs of the revised brief (11 and 10; the case was no longer unseen). One
new spec went from 11 to 10 and one old spec from 9 to 7. A lead of two points or
fewer may be the judge.

**Ranking and rubric disagreed twice.** The judge had ranked the new
principal-engineer runs first and last, and an old splitting plan first.

**What stayed bad.**

- No reviewer saw that opening a conversation could end another one's work, or that
  the last row left no way on.
- No splitting plan weighed the agent's own sandbox against building one; the
  real feature later removed the one it built.
- No improve-tab spec showed every measured habit against its limit.
- The repo-inspector found 2 to 4 of 46 files under either brief.

The 38 runs cost $141.4, judges excluded.

## What we changed

Commits 5dc303f2b8 and 95547dc3fd carry the first tested briefs. Commit 4aa185e30b
revised most again from the judges' remarks, so the current text is **not** the
text scored. None had reached the main branch at the time of writing.

**What must come next.** On the fixed exam written afterwards (five subjects, 100
points each, an answer key that never changes), a brief needs three runs an arm,
two judges and ranges that do not overlap. A subject its author has read does not
count.

## What it does not show

- **Eight of ten cases were tuned.** They show that an agent follows a new rule,
  not that it copes with new work.
- **One or two runs an arm and mostly one judge**, the same model as the runs. The
  lead wrote both the briefs and the rubrics.
- **The repo-inspector's key is disputed**: many deleted files may have held a
  promise. Its two other rubric lines were not scored.
- Load was not measured.

## Sources

- The experiment archive: run logs, tasks, briefs, rubrics, results log.
- The marketer's and the planner's tuned runs, in the session's working files.
- The judges' reports, in the session transcript. Pull request 4831.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-22): the planner's and the repo-inspector's scores above are withdrawn: the answer keys paid the rewritten brief's own rules and took past deletions for the truth. On a judge that passed a test of its own, the old planner brief was chosen 8 times and the new one 6 [newer post](2026-12-22-a-ruler-that-paid-obedience.md).
