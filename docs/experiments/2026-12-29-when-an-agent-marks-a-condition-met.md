---
title: "Asked in the answer, it ticked as it worked"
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

# Asked in the answer, it ticked as it worked

## Question

Does Claude Code mark a ticket's condition as met while it works, when the
request does not ask for it, and what makes it do so? With the ask in the tool
server's instructions and tool description, 1 of 4 runs marked any condition
before closing the ticket. With the ask also in the answer that opens the ticket,
3 of 3 did. Seven runs are too few to exclude chance.

## Why it mattered

Results came only with the close: a maintainer watching a ticket saw 0 of 3
conditions met after the agent had seen all three. In an
[earlier trial](2026-12-29-where-the-ticket-sentence-must-stand.md), whether an
agent opened a ticket at all went with where the asking sentence stood.

## Method

Each run was one headless Claude Code agent in its own worktree of a throwaway
JavaScript repository under Git®, with nobody answering and only our tool server
connected. The measure was at least one `update_ticket` call with `checked`
before the call with `close`; we also counted the conditions marked by then.

- **Small task:** three changes, tests, the README and one commit.
- **Larger task:** four changes in order, each tested and committed.

| Arm | What asked for the mark |
|---|---|
| Instructions | The server's instructions and the tool's description |
| Instructions, rule | Those, plus the app's rule in `AGENTS.md` |
| Answer | Instructions, plus a sentence in the answer of `start_ticket` |
| Answer, rule | All of these |

The sentence in the answer:
`Do one point of done_when at a time. As soon as you saw it met, and before you go on to the next, call update_ticket with ticket "T-7" and checked: the person watches it fill in.`

The baseline is our own wording without it, on the same machine and tasks.

**Environment:** Claude Code 2.1.358 with the maintainer's global instructions on
one Mac, 2026-12-29, 16:52 to 16:56 KST. The repository had five files. Runs one
and two ran together, then three and four, then five to seven. The server was
built from uncommitted work on the base commit. Load, sessions and worktrees were
not sampled.

## Results

Each agent wrote five conditions before its first edit. Seconds are rounded.

| Run | Task, arm | Marked before the close | Turns | Seconds | Output tokens |
|---|---|---|---|---|---|
| One | Small, instructions | 0 of 5 | 8 | 37 | 4,390 |
| Two | Small, instructions | 0 of 5 | 6 | 28 | 3,424 |
| Three | Larger, instructions | 3 of 5 | 13 | 56 | 6,854 |
| Four | Larger, instructions, rule | 0 of 5 | 9 | 64 | 7,985 |
| Five | Larger, answer | 3 of 5 | 12 | 56 | 6,749 |
| Six | Small, answer | 4 of 5 | 12 | 38 | 4,444 |
| Seven | Larger, answer, rule | 3 of 5 | 12 | 55 | 6,736 |

- **More marks when the answer asks: likely.** 10 of 15 conditions against 3 of
  20. If the sentence did nothing, chance alone would still put all three of its
  runs among the four that marked about 11% of the time (4 of 35 splits).
- **Working in steps is part of it: likely.** Runs one and two made all changes
  in one command, with no moment between conditions. Run six, on the same task,
  took three steps and marked after each. The sentence asks for steps and marks,
  so the trial cannot say which part did it.
- **The rule alone was not enough in its one run: shown for that run.** Run four
  tested and committed the first change before beginning the second, yet marked
  nothing. Why is unknown.
- **Marks came at once.** Each of the 12 marking calls came 1.8 to 4.0 seconds
  after the output of the command before it.
- **No run marked all five early.** The last one or two came with the close.
- **Cost:** no measurable slowdown; the two groups' times overlap. The seven runs
  cost 2.85 USD by the tool's count.

## What we changed

Commit `e07d953bb0` keeps the sentence in the answer, and the rule as run seven
had it. Decision `f3fdadd4` records that a condition is marked once seen met.

## What it does not show

- Seven runs, one or two for each task and arm, one model at one effort.
- The wording changed too: the rule of run seven also said to mark before going
  on.
- The runs with the sentence all came last, and earlier runs' tickets and
  branches were visible. Runs one and four read other runs' branches.
- No arm put an unrelated sentence in the answer.
- The server was rebuilt between the groups. The logs do not hold the tool's
  description, so its staying the same is unproved.
- Whether each mark was true was not scored. Nine of the 13 marks name a commit;
  all nine exist.
- A toy repository, runs of about a minute, no other agent.
- The authors of the feature ran the trial.

This holds while the answer of `start_ticket` carries that sentence. To recheck,
give an agent a task of several steps and look for `checked` before `close`. The
decision names a test in real use: of the first ten tickets with two or more
conditions, fewer than five marked early would refute it.

## Sources

- Event streams of the seven runs: calls, answers, turns, times, tokens, cost.
- Session records: effort, requests, and the server's instructions, the same in
  all seven.
- The seven tickets and the throwaway repository's commits.
- Decision `f3fdadd4` (the 0 of 3). The raw files are not kept.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.

Git® is a trademark of its respective owner.
