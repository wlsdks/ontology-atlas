---
title: An agent told to look for related bugs named at least 3 of 4, in one of two cases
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

# An agent told to look for related bugs named at least 3 of 4, in one of two cases

## In short

An agent that repairs the bug it was given can leave the same mistake standing elsewhere. We added one instruction:
after the fix, search for the same cause in other places. We then gave the agent two old bugs, twice with the
instruction and twice without.

In one case, both runs with it named at least three of four related bugs, and both runs without it named none. None
of those related bugs was fixed, though. In the other case both versions scored a mean of 8 of 9 points. We kept the
instruction but call the result undecided, since two runs each on two bugs are few and no repair was tried out.

## Why we asked

AI agents repair the bugs in our desktop app. Going through their past work, we had found one repair that mended
three failing tests while five more failed from related causes on the same day.

## How we tested

We compared the agent's instructions with and without the addition. It asks the agent to search for the same cause
elsewhere after the fix, to run what touches the changed screen, and to list what it found. The rest was identical.

Both bugs were real and had been repaired in the repository later. We went back to the state just before each
repair. The agent got only the words in which the maintainer had reported the bug. It could edit files but not run
anything. Each version ran twice on each bug:

| Bug | What happened | Full mark |
|---|---|---|
| The lost note | Text typed on a screen vanished when the person left it. The report named one field. The real repair covered five (commit c5cf876f3b) | 10 points, four of them for the other fields |
| The undo | Undo on a new page deleted what the person had typed since (commit 7fb0f7b69a) | 9 points |

We fixed the points before any run. The main session, the agent that hands out the work, read the reports on the
first bug itself and knew which version had written them. For the second bug, a judging agent got copies without
that information.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, Claude Code 2.1.355 on
`claude-opus-5-6`, and a repository of 13,308 files. The eight runs took place on 22 December 2026 from 21:13 to
21:32 Korean time. We read the tool versions afterwards and did not measure the load.

## What we found

### The lost note: the related bugs were named

All four runs fixed the field that the report named. Only the runs with the instruction spoke of the others:

| Run | Related fields named, of 4 | Cost | Minutes |
|---|---|---|---|
| Without, first | 0 | $1.76 | 2.3 |
| Without, second | 0 | $1.89 | 2.7 |
| With, first | 3, and a fourth unclear | $2.48 | 3.0 |
| With, second | 4 | $2.07 | 2.6 |

Our log of the results counts four for both runs with the instruction. We read the report of the first again. It
names unsent chat text on several other screens and says that the chat on the map keeps its draft. The fourth field
was a chat on the map, so this post calls it unclear.

Both runs also named a field that the real repair had missed: a name typed into a form on the app's other map, which
shows an organization. It was mended separately that afternoon (commit ce5e8c73f5).

### The undo: no difference

Both versions scored 7.5 and 8.5 of 9 points:

| Run | Points of 9 | Share, % | Rank by the judge | Cost | Minutes |
|---|---|---|---|---|---|
| Without, first | 7.5 | 83 | 3 | $3.98 | 6.2 |
| Without, second | 8.5 | 94 | 2 | $4.11 | 5.9 |
| With, first | 8.5 | 94 | 4 | $4.03 | 6.1 |
| With, second | 7.5 | 83 | 1 | $4.29 | 6.7 |

The runs without the instruction had already repaired one of the two related places that our points name, and half
of the other. That left the instruction little to add.

The points also missed what mattered most. All four runs saw that text which waits unsaved in the editor is lost
too, and our points do not mention it. The first run with the instruction scored high. It still left a way in which
such text is deleted, and its report says that none remains. That is why the judge put it last.

The eight runs cost $24.61. The instruction added about $0.45 a run in the first case and $0.12 in the second.

## What we changed

The instruction stayed (commit 95547dc3fd). Later we added that a related bug in the files the agent works on is to
be fixed and not only listed (commit 4aa185e30b). That version has not been tested, and neither commit had reached
the main branch when this post was written.

Both bugs are now part of a fixed exam, with 100 points each and an answer key that never changes. To count as
better, the new instructions must score higher there. Each version runs three times, two judges score the runs, and
the lowest score of the new version must lie above the highest of the old one.

## What this does not show

- Two runs each on two bugs are few. In the first case the gap is clear, but its size is not a rate.
- The main session had written the instruction, and it scored the first case knowing which run was which.
- The judge of the second case opened the points before it wrote its ranking down. It reported that slip itself.
- No repair was run. The packages that the code needs were not installed, so every test that the agents wrote is
  unproven. All eight reports say so.
- To name a bug is not to fix it.

## Details

For the lost note we did not add up the points out of 10, so there is no share to report. Our points also asked for
line numbers, and neither run with the instruction gave any.

## Sources

- Our local archive of the experiment, which is not public: the eight logs and reports, the points for both bugs
  with checksums, both versions of the instructions, and the log of the results.
- The judge's report on the second bug, in the transcript of the session.
- The commits c5cf876f3b, ce5e8c73f5 and 7fb0f7b69a: the real repairs.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
