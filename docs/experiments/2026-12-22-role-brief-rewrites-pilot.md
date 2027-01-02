---
title: Five AI agents scored higher with new instructions, on cases the author already knew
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

# Five AI agents scored higher with new instructions, on cases the author already knew

## In short

To see whether AI agents would do better, we changed the instructions of seven around their own past failures. This
pilot ran old and new instructions twice each in eight cases, and once each in two more. In the eight, the new ones
had the higher mean in seven, and in five both new runs beat both old ones. The repository auditor did not improve.

Three of the eight no longer count: the planner's and the auditor's scores were withdrawn the same day, because their
answer lists were unsound. In the other five the new instructions lead, but their author knew those cases. That shows
that agents follow a new rule, not that they cope with new work.

## Why we asked

An audit that day had named past failures of our AI agents, and had tested no remedy. Each agent has a file of
instructions for its role: one reviews code, one plans pages, one chooses words. Together they work on Ontology Atlas,
a desktop app in which people and agents keep one map of a codebase. The maintainer wanted every role to work at the
level of the best in its field.

## How we tested

The main session, the agent that talks with the person and hands out work, changed a few steps in the instructions of
five roles and rewrote those of two, the marketer and the planner. Old and new instructions then got the same task,
the same copy of the repository, the same tools and the same model. We compared only with our own earlier text.

What earns full marks was written down before the runs. For most cases it was a list of 4 to 15 lines worth one point
each, mostly drawn from what later happened to the real work. For the agent that audits the repository, it was the 46
test files, of 93, that a later review had deleted. One agent judged each case that had a list. It got copies that did
not say which instructions had produced them, and ranked them before it opened the list.

We call a case known when the author had seen its outcome while writing the instructions, and unseen when we chose it
after the instructions were fixed.

**Environment.** One Mac with an Apple M5 Pro, macOS 27.2.1, Claude Code 2.1.355 with the model `claude-opus-5-6`, a
repository of 13,308 files, on 2026-12-22 from 19:57 to 21:28 KST. The tool versions were read afterwards. We did not
measure the load.

## What we found

The new instructions are ahead in every row but the last. Ten cases are listed. Eight have two runs of each text, and
two have one. The five agents of the title are the rows without a star, whose scores still stand. Each cell gives
points, then their share of full marks in percent. Shares of different cases are not on one scale:

| Role and case | Full marks | Old instructions | New instructions | Both new ahead of both old |
|---|---|---|---|---|
| Marketer, whom the product is for (known) | 12 | 4, 4 (33, 33) | 12, 11 (100, 92) | Yes |
| Planner, page of live sessions (known) * | 13 | 6 (46) | 10 (77) | One run each |
| Planner, map of an organization (known) * | 13 | 5 (38) | 9 (69) | One run each |
| Planner, page of sources (unseen) * | 15 | 5, 9 (33, 60) | 11, 9 (73, 60) | No |
| Planner, tab for improvements (unseen) * | 15 | 7, 6 (47, 40) | 10, 10 (67, 67) | Yes |
| Chooser of words, one label (known) | 6 | 2, 2 (33, 33) | 5, 4 (83, 67) | Yes |
| Code reviewer, one page (known) | 5 | 1, 0 (20, 0) | 3, 3 (60, 60) | Yes |
| Engineer for hard technical questions, one proof (known) | 4 | 2, 2 (50, 50) | 4, 4 (100, 100) | Yes |
| Splitter of work among agents, one feature (known) | 5 | 1, 2 (20, 40) | 4, 2 (80, 40) | No |
| Auditor of the repository, 93 test files (known) * | 46 | 4, 3 (9, 7) | 2, 2 (4, 4) | No, behind |

\* Withdrawn later the same day. In the planner's lists, some lines paid for doing what the new instructions say. The
auditor's list took past deletions for the truth. A judge that had passed a test of its own later preferred the old
planner's plans 8 times and the new one's 6. The Follow-up at the end links that test. It says "repo-inspector" for
the auditor, "brief" for the instructions and "answer keys" for the lists.

### What the new instructions did not repair

The code reviewer shows how far the gain goes. Its case was one page of the app. With the old instructions it earned 1
and 0 of 5 points, with the new ones 3 and 3. But no reviewer, old or new, saw that opening a conversation could end
the work of another one, or that the last row offered no way to go on.

Other faults stayed too:

- A coding agent comes with a sandbox, which limits what it can touch. No plan for splitting the work weighed using
  that against building one of our own. The real feature later removed the one it had built.
- No plan for the improvements tab showed every measured habit against its limit.
- The auditor found 2 to 4 of 46 files with either text.

### How far the judge can be trusted

A second judge scored the page of sources again, together with two runs of a revised text. It gave one new plan 10
where the first judge had given 11, and one old plan 7 in place of 9. So a lead of two points or fewer may come from
the judge alone.

The ranking and the points also disagreed twice. Before it saw the lists, the judge had put the two new runs of the
engineer first and last, and an old plan for splitting the work first.

The 38 runs cost $141.4, without the judges.

## What we changed

Commits 5dc303f2b8 and 95547dc3fd hold the first instructions that we tested. Commit 4aa185e30b revised most of them
again from the judges' remarks, so the text in use is not the text that was scored. None of this had reached the main
branch when we wrote this.

The next comparison has to use the fixed exam that we wrote afterwards, with five subjects of 100 points each and a
list of answers that never changes. It needs three runs of each text and two judges, and the lowest score of the
better text must lie above the highest of the other. A subject that the author of the instructions has read does not
count.

## What this does not show

- The pilot does not show that the new instructions help with new work. Eight of ten cases were known to their author,
  and the scores of the other two are withdrawn. So are those of two known cases of the planner and of the auditor's
  only case.
- We do not know how much results vary. Each text had one or two runs in a case, and mostly one judge, which is the
  same model as the agents it judged.
- The main session wrote both the instructions and the lists.
- The auditor's result says little. Many of the deleted files may have protected something, so its list is in dispute.
  Besides the 46 files, its list had two other lines, which were not scored.

## Details

The planner's instructions changed between its two unseen cases. After the page of sources had been judged, the main
session added three rules, fixed the text, and then chose the improvements tab. The two runs of this revised text that
the second judge scored on the page of sources got 11 and 10. By then that case was no longer unseen.

## Sources

- The experiment archive, which is not public: the logs of the runs, the tasks, the instructions, the lists and the
  log of results.
- The marketer's and the planner's runs on known cases, in the session's working files.
- The judges' reports, in the session transcript.
- Pull request 4831, which deleted the 46 test files, and
  [another test that used this list](2026-12-22-one-context-per-file-audit-pilot.md).
- Related tests: [the names for one page](2026-12-22-needs-you-name-rounds.md) and
  [an earlier test of the roles](2026-12-20-membership-bars-rerun.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Follow-up (2026-12-22): the planner's and the repo-inspector's scores above are withdrawn: the answer keys paid the rewritten brief's own rules and took past deletions for the truth. On a judge that passed a test of its own, the old planner brief was chosen 8 times and the new one 6 [newer post](2026-12-22-a-ruler-that-paid-obedience.md).

Reworded (2027-01-02): the first version is in the repository's history.
