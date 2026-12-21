---
title: Readers chose Running over observation for live agents
doc_type: experiment
status: historical
area: naming
id: 2026-12-21-running-tile-name-test
date: 2026-12-21
subjects:
  - app rail
  - Running
  - Agents
  - product-planner
method: five-second-test
metrics:
  names_tested: 18
  readers: 156
  rounds: 3
  find_live_session_readers_winner: 36
  find_live_session_correct_winner: 36
  find_live_session_readers_observation: 12
  find_live_session_correct_observation: 1
  type_to_session_readers_winner: 12
  type_to_session_correct_winner: 12
  type_to_session_readers_observation: 6
  type_to_session_correct_observation: 0
  overlap_with_agents_readers_winner: 48
  overlap_with_agents_winner: 48
  setup_task_readers: 156
  setup_task_harness_first: 108
  setup_task_agents_first: 48
verdict: adopted
links:
  - docs/experiments/2026-12-20-rail-words-round-2-and-tree-tests.md
  - docs/specs/2026-12-21-running-tab.md
  - decision 5b83163d
  - decision 3c3c2560
  - decision efb93f30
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
  rustc: "1.100.0 (0ef1bc386 2026-11-09)"
  models: "lead: opus high; product-planner: opus high; readers: sonnet default"
  ci_runner: none
  base_commit: "74710f301e34e76d98a27c6b9d58ba217922898f"
---

## Question

Once agent setup has its own Agents tile, what should the tile for live agent
sessions be called? **Running**: 36 of 36 English and Korean model readers opened
it to see which sessions still work, against 1 of 12 for "observation", the
owner's first word. It did not cure the overlap with Agents.

## Why it mattered

One tile, Agents, held the board of live sessions and the way to setup. The owner
opened it to set up an agent and met the board. The split needed a second name.

## Method

Each reader was a fresh `claude -p --model sonnet --tools "" --setting-sources ""`
from an empty folder. It read a nine-item text rail with one label changed in slot
6, between Needs input and Review, and Agents in slot 9. It named the item to
open first for each task and the items that sound like the same place. The
product-planner agent wrote each rule before its round. Korean labels appear as
English glosses.

| Round | Readers | Labels | Rule |
|---|---|---|---|
| 1 | 60 | 5 English, 5 Korean, 6 readers each | At least 5 of 6 right on four tasks; at most 2 of 6 naming Agents as the same place |
| 2 | 36 | Korean Running and "state of the work", 12 each; Japanese and Chinese Running, 6 each | Three-task total; a margin of 4 of 36 decides |
| 3 | 60 | 4 English, 4 Korean, 1 Japanese, 1 Chinese, 6 each | Adds typing to a session; a challenger needs 3 of 24 more than the incumbent |

Round 3's rule, written after round 2's scores, answered an owner request made before
round 2: judge the screen as a place to act on agents, not only watch them. There was
no control, since the old label, Agents, is now the neighbour.

Environment: one Mac, Claude Code 2.1.353, under 5 minutes from first answer to last.
Hardware and tool versions were read later that day. Load, open sessions, the exact
Sonnet version and token cost were not recorded.

## Results

Correct first clicks, all rounds pooled:

| Label | See which sessions still work | See which agent uses the CPU | Type to a running session |
|---|---|---|---|
| Running (English) | 12/12 | 6/12 | 6/6 |
| Running (Korean) | 24/24 | 22/24 | 6/6 |
| Observation (Korean) | 1/12 | 12/12 | 0/6 |
| Observe (English) | 6/6 | 6/6 | not asked |
| Monitor, monitoring (both) | 12/12 | 12/12 | not asked |
| State of the work (Korean) | 24/24 | 17/24 | 5/6 |
| Work status (English) | 6/6 | 0/6 | 0/6 |
| Sessions (both) | 12/12 | 1/12 | not asked |
| Work, Tasks (English), work (Korean) | 0/18 | 0/18 | 0/18 |
| Activity (English) | 0/6 | 1/6 | not asked |

Japanese and Chinese Running got 12 of 12 on the first task and 3 of 12 on the CPU
task. Their "work status" labels got 12 of 12, 2 of 12 and, for typing, 5 of 12.

- **Round 1: no label passed.** Every one missed the overlap line: 4 to 6 of 6
  readers named Agents. English Running and Observe met all the other lines.
- **Round 2: the Korean "state of the work" won**, 32 to 28 of 36, exactly the
  margin that decides.
- **Round 3 reversed it**: Korean Running 20, "state of the work" 11, observation 6,
  work 1, of 24. English Running scored 12, Work status 7, Work and Tasks 0.
- **Running overlaps Agents for 48 of 48 readers** in four languages.
- **Installing Codex: 108 of 156 opened Harness first, 48 Agents.** For Running
  alone, 29 and 19 of 48.
- **Unexplained swing:** from round 1 to round 3, which only added two tasks, English
  Running fell from 6 of 6 to 0 of 6 on both the CPU and the install task.

## What we changed

The board's tile and page became Running, and Agents became setup only (decision
5b83163d, which overturns parts of 3c3c2560 and efb93f30).

## What it does not show

- The readers are one model, not people, on a text rail without icons or hints.
- Cells are small, mostly 6 readers. Repeats of one prompt to one model are not
  independent people: 36 of 36 is agreement, not a rate for users.
- No label met round 1's overlap line in round 1; Running was chosen on the tasks.
- The choice depends on the task set: Korean Running lost round 2 and won round 3.
- The English typing task contains the word "running", which may have helped. The
  Korean task uses another word and also got 6 of 6.
- The tested rail said Agents. English and Chinese now say Agent setup, which no
  reader saw, so the install figures do not describe those rails.

## Sources

- Rules, prompts, 156 answers and scoring scripts, session working files,
  2026-12-21. Every figure was recounted from the answers; none was dropped.
- The product-planner's transcript: order of events, Claude Code version.
- `pnpm experiments:env`: the environment.
- Earlier round: [rail words and tree tests](2026-12-20-rail-words-round-2-and-tree-tests.md).

Written with AI agents.

Text CC BY 4.0; code MIT.
