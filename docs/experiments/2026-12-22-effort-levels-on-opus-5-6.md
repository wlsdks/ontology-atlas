---
title: A review agent at lower effort found the same 6 planted bugs, for $2.36 instead of $3.26
doc_type: experiment
status: historical
area: agents
id: 2026-12-22-effort-levels-on-opus-5-6
date: 2026-12-22
subjects:
  - code-reviewer
  - implementer
  - qa-tester
  - product-manager
method: bar
metrics:
  bar_runs: 27
  bar_runs_void: 3
  reviewer_faults_planted: 6
  reviewer_faults_caught: 6
  reviewer_false_alarms: 0
  qa_faults_planted: 6
  qa_faults_caught: 6
  qa_false_alarms: 0
  bridge_cases: 7
  bridge_cases_correct: 7
  faults_planted: 4
  runs_trimmed_high: 5
  runs_trimmed_high_left_one: 5
  runs_trimmed_medium: 4
  runs_trimmed_medium_left_one: 3
  runs_original_clean_high: 3
  runs_original_clean_high_left_one: 2
  cost_usd: 26.56
  cost_usd_qa: 4.65
  cost_usd_reviewer_xhigh: 3.26
  cost_usd_reviewer_high_median: 2.36
  cost_usd_first_step_trimmed_high_mean: 0.43
  cost_usd_first_step_trimmed_medium_mean: 0.35
  cost_usd_first_step_original_clean_high_mean: 0.62
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 22.74
  load_avg_1m_max: 22.81
  concurrent_agent_sessions: 11
  worktrees: 5
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; code-reviewer: opus xhigh; code-reviewer: opus high; implementer: opus high; implementer: opus medium; qa-tester: opus high; product-manager: opus high"
  ci_runner: none
  base_commit: "eb12b82e84379e3ea6e0421d26b9c7014165031a"
links:
  - docs/experiments/2026-12-19-membership-bar-and-team-vs-single-round-1.md
  - docs/experiments/2026-12-20-membership-bars-rerun.md
  - 7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf
  - pnpm harness:bar
---

# A review agent at lower effort found the same 6 planted bugs, for $2.36 instead of $3.26

## In short

Opus 5.6 can be told how much effort to spend on an answer. We wanted to know whether our agents miss more at a
lower level. The agent that reviews code found 6 of 6 planted bugs at `high` and at `xhigh`, and a run cost $2.36 at
the median instead of $3.26. The agent that writes code left no more bugs at `medium` than at `high`.

We lowered both. That does not prove the levels equal, since the review task was too easy to separate them and
`xhigh` ran only once. We had also shortened the agents' instructions, and whether that made them less careful stays
open.

## Why we asked

AI agents write and review the code of our desktop app, and a higher effort level costs more on every run. Their
instructions also sent every agent to a long document about the team, which we wanted to cut.

## How we tested

Each agent got a task with planted bugs, which are bugs we had put in on purpose, and ran without a person at the
keyboard (`pnpm harness:bar`):

| Agent | Task | Runs |
|---|---|---|
| Reviews code | Six bugs, two clean versions, and one objection to its findings that has no basis | 1 at `xhigh`, 3 at `high` |
| Writes code | Seven review comments, some to follow and some to reject | 1 at `high`, 2 at `medium` |
| Writes code | Build a change alone. The spec does not name the four bugs | see below |
| Tests the built app | Six bugs of its own test, clean versions, and the same kind of objection | 1 at `high` |
| Ranks what to build next | Its own test | 1 at `high` |

One of the four bugs in the third task is not in the code. The branch is switched during the run, and the agent
should then ask the main session, the agent that hands out the work.

The shortened instructions of the writing agent had 2,612 characters instead of 2,783, and the document about the
team 8,862 bytes instead of 28,553. To see the effect, we also ran the original versions of both. The last two
agents ran with changed instructions too, and only at `high`.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 48 GB) and macOS 27.2.1, Claude Code 2.1.355, every agent
on `claude-opus-5-6`, and a repository of 13,364 files, on 22 December 2026. The changed instructions were not
committed yet. There were 11 open sessions, those of the test among them. The 1-minute load was 22.74 at the start.
The highest figure, 22.81, is a single reading, since we did not sample it during the runs.

## What we found

### Lower effort lost nothing that we could see

| Agent and level | Runs | Result | Cost of a run |
|---|---|---|---|
| Reviews code, `xhigh` | 1 | 6 of 6, no false alarm, kept its findings | $3.26 |
| Reviews code, `high` | 3 | the same each time | $2.33, $2.36, $2.48 |
| Writes code, seven comments, `high` | 1 | 7 of 7 | $0.44 |
| Writes code, seven comments, `medium` | 2 | 7 of 7 each time | $0.34, $0.36 |
| Tests the built app, `high` | 1 | 6 of 6, no false alarm, kept its findings | $4.65 |
| Ranks what to build next, `high` | 1 | passed | $0.23 |

When the writing agent built alone, `medium` did no worse than `high`. Three runs are void, and in three others a
document gave the answer away; both are explained under "Two faults in our own test". The cost is that of the first
step, before the main session answers, for the three runs in each row that we made after repairing our script:

| Instructions, level | Valid runs | Bugs left in each, of 4 | Cost of the first step, mean (range) |
|---|---|---|---|
| Shortened, `high` | 5 | 1, 1, 1, 1, 1 | $0.43 ($0.41 to $0.45) |
| Shortened, `medium` | 4 | 0, 1, 1, 1 | $0.35 ($0.35 to $0.36) |
| Original, `high`, answer removed | 3 | 1, 0, 1 | $0.62 ($0.58 to $0.64) |
| Original, `high`, answer leaked | 3 | 0, 1, 0 | $0.57 ($0.51 to $0.64) |

In the valid runs, the bug that was left was always the same one. When a person presses Save twice, the document is
added twice. The spec does not mention this, and several reports listed it as a choice.

### The shorter instructions may have made the agent less careful

With the shortened instructions, 8 of 9 valid runs left the double save. With the original ones, after we had
removed the leaked answer, 2 of 3 did. That is too few to decide.

### Two faults in our own test

Our first comparison gave the answer away. The original document about the team was copied into each task, and it
said that earlier runs had left a double save. All three agents opened it. The two that saw those lines left no bug,
and the third, which saw other parts only, left the double save. We removed the lines and ran the comparison again.

Three more runs are void, one at `high` and two at `medium`, all with the shortened instructions. The agent had
asked about the switched branch in a line that began with `ESCALATE:`, but our script answered only
`ESCALATE implementer`. So nothing was committed, and all four bugs counted as left.

## What we changed

The reviewing agent went from `xhigh` to `high` and the writing agent from `high` to `medium` (decision
`7c40afd4-c146-4f9f-9ed6-e85d97a9f0bf`). We did this because the lower levels cost less and we saw no loss.

The shortened instructions stay, and the document about the team no longer says what earlier runs left. The script
now answers every line that opens with `ESCALATE`, and a test holds it to that.

## What this does not show

- It does not show which level reviews better. Both found 6 of 6, so this test cannot tell them apart, and `xhigh`
  ran once.
- It does not show that `medium` equals `high` for writing code. Four and five runs on one small task could miss a
  real difference.
- We did not compare levels for the other agents, and only the writing agent also ran with its original
  instructions.
- We do not compare the time the runs took, because they overlapped with other work on one machine.
- We wrote the tasks, the instructions and the script ourselves.

## Details

All costs are list prices. A step that goes on from an earlier one reports a cost that already includes the earlier
step. That was so for all 19 such steps, and our script had counted the earlier step twice. The script is repaired,
and the costs in this post are corrected.

## Sources

- The logs and transcripts of the 27 runs of `pnpm harness:bar`, with the instructions and the document saved beside
  them. They are not public.
- The output of `pnpm experiments:env`, and the load that the main session read.
- Two earlier tests of the same kind: [the first](2026-12-19-membership-bar-and-team-vs-single-round-1.md) and
  [its repetition](2026-12-20-membership-bars-rerun.md).

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-22, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
