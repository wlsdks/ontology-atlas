---
title: "When a tool's answer asked, agents ticked off points in 3 of 3 runs; otherwise in 1 of 4"
doc_type: experiment
status: historical
area: agents
id: 2026-12-29-when-an-agent-marks-a-condition-met
date: 2026-12-29
subjects:
  - tickets
  - MCP tool answers
  - AGENTS.md rule
method: trial
metrics:
  runs: 7
  arms: 4
  runs_instructions_only: 4
  runs_instructions_only_marked: 1
  runs_answer_asks: 3
  runs_answer_asks_marked: 3
  conditions_instructions_only: 20
  conditions_instructions_only_marked: 3
  conditions_answer_asks: 15
  conditions_answer_asks_marked: 10
  cost_usd: 2.85
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: none
  load_avg_1m_max: none
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.101.0 (4fe83d837 2026-12-22)"
  models: "tested-claude-code: claude-opus-5-6 medium"
  ci_runner: none
  base_commit: "d7134dcc6d73f7fe00a87f459fc260fea9bfd7d7"
links:
  - docs/specs/2026-12-28-tickets-agents-write.md
  - docs/records/decisions/2026-12-29-condition-marked-while-working-f3fdadd4-ab7d-4df7-8ae8-0a2cc5984dcb.md
---

# When a tool's answer asked, agents ticked off points in 3 of 3 runs; otherwise in 1 of 4

## In short

A coding agent can write down the points that make its work done, and tick each one off while it works. We wanted to
know what makes it do so when the person does not ask. We gave small tasks to Claude Code in seven runs. When only
the tool's own texts or a rule file asked for the ticks, 1 of 4 runs made any before the end. When the tool's answer
asked too, 3 of 3 did.

We kept the sentence in the answer. Seven runs are too few to exclude chance, and the runs with the sentence all
came last.

## Why we asked

In our desktop app, Ontology Atlas, an agent can open a **ticket** for its work. The ticket lists the points that
make the work done, and a person can watch it fill in.

One ticket showed a maintainer 0 of 3 points met although the agent had seen all three, because results came only
with the close of the ticket. In an [earlier trial](2026-12-29-where-the-ticket-sentence-must-stand.md), whether an
agent opened a ticket at all went with where the sentence that asks for it stood.

## How we tested

Each run was one Claude Code agent without a person at the keyboard. It worked in its own copy of a small JavaScript
repository, made for the trial under Git®, and only our tool server was connected. None of the requests asked for
ticks.

There were two tasks. The **small** one had three changes, tests, the README and one commit. The **larger** one had
four changes in order, each tested and committed.

An agent opens a ticket with the tool `start_ticket`. It ticks a point with `update_ticket` and `checked`, and ends
with `update_ticket` and `close`. We counted a run as a success when it ticked at least one point before the close.

The tool server always asked for the ticks in its instructions and in the description of the tool. In some runs we
added one or both of these:

- a sentence in the answer that `start_ticket` gives;
- a rule in the repository's `AGENTS.md`, the file of instructions for agents.

This was the sentence in the answer:
`Do one point of done_when at a time. As soon as you saw it met, and before you go on to the next, call update_ticket with ticket "T-7" and checked: the person watches it fill in.`
Here `done_when` is the list of points, and T-7 is the number of the ticket. We compared with our own wording
without it, on the same machine and tasks.

**Environment.** Claude Code 2.1.358 with `claude-opus-5-6` at medium effort and the maintainer's global
instructions, on one Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, on 29 December 2026 from 16:52 to
16:56 KST. The repository had five files. The server was built from uncommitted work on commit `d7134dcc6d`. The
load, other sessions and other working copies were not recorded.

## What we found

Every agent wrote five points before its first edit. With the sentence in the answer, each of the three runs ticked
most of them while it worked. Without it, three of the four runs ticked none. The last column counts the points, of
five, that were ticked before the agent closed the ticket:

| Run | Task | Sentence in the answer | Rule in `AGENTS.md` | Ticked before the close |
|---|---|---|---|---|
| One | Small | no | no | 0 of 5 |
| Two | Small | no | no | 0 of 5 |
| Three | Larger | no | no | 3 of 5 |
| Four | Larger | no | yes | 0 of 5 |
| Five | Larger | yes | no | 3 of 5 |
| Six | Small | yes | no | 4 of 5 |
| Seven | Larger | yes | yes | 3 of 5 |

That makes 10 of 15 points with the sentence and 3 of 20 without it. The sentence is probably the cause, but seven
runs cannot exclude chance. If it did nothing, chance alone would still put all three of its runs among the four
that ticked about 11% of the time (4 of 35 ways to split the runs).

The small task shows what the ticks went with:

| | Runs one and two, without the sentence | Run six, with it |
|---|---|---|
| How the agent worked | All changes in one command | Three steps |
| What it ticked before the close | Nothing | One or more points after each step |

With all changes in one command there is no moment between two points, so working in steps is probably a part of it.
The sentence asks for steps and for ticks, and we cannot say which of the two did it.

Run four had only the rule in `AGENTS.md`. It tested and committed the first change before it began the second, and
still ticked nothing. The rule alone was not enough in this one run, and we do not know why.

When the ticks came, they came within seconds of the command before. No run ticked all five early. In the runs that
ticked, the last one or two came with the close.

We measured no slowdown, since the times of the two groups overlap ("Details").

## What we changed

The sentence stays in the answer, and the rule stays as run seven had it (`e07d953bb0`). Decision `f3fdadd4` records
that a point is ticked once the agent has seen it met.

## What this does not show

- There were seven runs, one or two for each task and wording, with one model at one effort.
- The runs with the sentence all came last. Earlier runs had left tickets and branches that later ones could see,
  and runs one and four read branches of other runs.
- No run had an unrelated sentence in the answer.
- The wording changed too. The rule of run seven also said to tick before going on.
- The server was built again between the two groups, and we cannot prove that the description of the tool stayed the
  same.
- We did not score whether each tick was true.
- It was a toy repository with runs of about a minute and no other agent at work.
- The authors of the feature ran the trial.

The result holds while the answer of `start_ticket` carries that sentence. To check it again, give an agent a task
of several steps and look for `checked` before `close`. Decision `f3fdadd4` also names a test in real use: fewer
than five early-ticked tickets among the first ten that have two or more points would refute it.

## Details

| Run | Turns | Seconds, rounded | Output tokens |
|---|---|---|---|
| One | 8 | 37 | 4,390 |
| Two | 6 | 28 | 3,424 |
| Three | 13 | 56 | 6,854 |
| Four | 9 | 64 | 7,985 |
| Five | 12 | 56 | 6,749 |
| Six | 12 | 38 | 4,444 |
| Seven | 12 | 55 | 6,736 |

Runs one and two ran at the same time, then three and four, then five to seven. The seven runs cost 2.85 USD by the
tool's own count.

Each of the 12 calls that ticked something followed 1.8 to 4.0 seconds after the output of the command before it.
Nine of the 13 ticks name a commit, and all nine commits exist.

The logs do not hold the description of the tool, which is why we cannot prove that it stayed the same.

## Sources

- The event streams of the seven runs: calls, answers, turns, times, tokens and cost.
- The session records: effort, requests, and the server's instructions, which were the same in all seven.
- The seven tickets and the commits of the trial repository.
- Decision `f3fdadd4`, for the 0 of 3.

None of these but the decision is public, and the raw files are not kept.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-29, except where it names a later day.

Text CC BY 4.0; code MIT. Git® is a trademark of its respective owner.

Reworded (2027-01-02): the first version is in the repository's history.
