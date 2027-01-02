---
title: All 36 AI readers looked for live agents under "Running", yet it still overlaps Agents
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

# All 36 AI readers looked for live agents under "Running", yet it still overlaps Agents

## In short

Our app was to get a screen of its own for AI agents at work, and we had to name it. We asked 156 AI readers where
in the menu they would look for agents that are still working. All 36 who had "Running" in an English or Korean menu
chose it. The Korean word for "observation", the first idea, got 1 of 12.

We called the screen Running. All 48 readers who saw that name, in four languages, also said that it sounds like the
same place as "Agents", another item in the menu. The readers were runs of one language model, most labels had only
6 readers a test, and the winner changed with the tasks we set.

## Why we asked

In our desktop app, one menu item, Agents, led both to the board of agents at work and to the screen that sets
agents up. The maintainer opened it to set up an agent and met the board. So the two were to be split, and the board
needed a name. The maintainer's first word for it was "observation".

## How we tested

Each reader was a fresh run of Claude Code in an empty folder, without tools or settings. It read the app's menu as
a list of nine items. The label under test stood in the sixth place, between Needs input and Review. Agents, which
would now mean setup only, stood in the ninth. For each task the reader named the item it would open first. It also
said which items sound like the same place.

The agent that plans our features wrote the rule of each test before that test ran:

| Test | Readers | Labels | Rule |
|---|---|---|---|
| 1 | 60 | 5 English and 5 Korean, 6 readers each | At least 5 of 6 right on four tasks, and at most 2 of 6 who take Agents for the same place |
| 2 | 36 | Korean "Running" and "state of the work", 12 each; Japanese and Chinese "Running", 6 each | The most right answers over three tasks, which is 36 for 12 readers; a lead of 4 decides |
| 3 | 60 | 4 English, 4 Korean, 1 Japanese and 1 Chinese, 6 each | The same with typing to a session added, so four tasks and 24 answers for 6 readers; a challenger needs 3 more right answers than the current name |

Our record names four of the tasks: find the sessions that still work, find the agent that uses the CPU, type to a
running session, and install an agent. It does not say which tasks the rule of each test scored, apart from typing.
The third test asked two tasks more than the first and still scored four, so some answers were left out of its
total.

We could not test the old label, Agents, for the board, because that word now names the setup screen.

Our documents are in English, so the Korean labels stand here by their meaning.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3. Other posts of these days name a Mac
with less memory and an older macOS. This was probably a second one, but our records do not say so. The readers ran
in Claude Code 2.1.353 with the model set to `sonnet`. Less than 5 minutes passed from the first answer to the last.
The hardware and the tool versions were read later that day. The exact Sonnet version, the load, the open sessions
and the token cost were not recorded.

## What we found

### Running won on the tasks

With "Running" in the menu, every reader chose it to find the sessions that still work and to type to one. The
Korean "observation" did well only for the question which agent uses the CPU. The table adds up all three tests.
Each cell gives the readers who chose the label, of all who were asked:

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

### The three tests did not agree

In the first test no label met the rule. With every one, 4 to 6 of 6 readers took Agents for the same place. English
"Running" and "Observe" met the rest of the rule.

The second test went against the later winner. Korean "state of the work" beat Korean "Running" by 32 to 28 of 36,
exactly the lead that decides.

The third test turned that around. English "Running" got 6, 0, 6 and 0 right answers on the four tasks we named,
which adds up to its 12 in the table:

| Third test, right answers of 24 | Korean | English |
|---|---|---|
| Running | 20 | 12 |
| State of the work, Work status | 11 | 7 |
| Observation | 6 | not in this test |
| Work | 1 | 0, and 0 for Tasks |

One swing is unexplained. The readers of the third test got two tasks more than those of the first, typing among
them, and the tasks were otherwise the same. Yet English "Running" fell from 6 of 6 to 0 of 6 on the CPU task and on
the task to install an agent.

### The overlap with Agents stayed

All 48 readers who saw "Running" said that it overlaps with Agents. Asked where to install Codex, a coding agent,
108 of the 156 readers first opened Harness, the menu item for what an agent reads and what it may do, and 48 opened
Agents. Of the 48 who saw "Running", 29 chose Harness and 19 Agents.

## What we changed

The board and its menu item became Running, and Agents came to mean agent setup only (decision 5b83163d, which
overturns parts of 3c3c2560 and efb93f30).

## What this does not show

- The readers were one model and not people, and they read a list of words without icons or hints.
- Each label had mostly 6 readers a test. Repeats of one prompt to one model are not independent people, so 36 of 36
  shows agreement and is no rate for users.
- In the first test, no label met the limit on the overlap with Agents. We chose "Running" for the tasks.
- The choice depends on the tasks: Korean "Running" lost the second test and won the third, whose rule was written
  after the scores of the second were known.
- The English task about typing contains the word "running", which may have helped. The Korean task uses another
  word and also got 6 of 6.
- The menu we tested said Agents. In English and Chinese the app then said Agent setup, which no reader saw, so the
  figures about installing do not describe those menus.

## Details

Japanese and Chinese "Running" got 12 of 12 on the first task and 3 of 12 on the CPU. The labels for "work status"
in these two languages got 12 of 12, 2 of 12 and, for typing, 5 of 12.

The rule of the third test was written after the scores of the second were known. It answered a request that the
maintainer had made before the second: to judge the screen as a place to act on agents as well as to watch them.

## Sources

- The rules, the prompts, the 156 answers and the scripts that scored them, from 21 December 2026. Every figure was
  counted again from the answers, and no answer was dropped.
- The transcript of the planning agent: the order of events and the version of Claude Code.
- The output of `pnpm experiments:env`: the machine.
- Decision 5b83163d: the names the app took.
- An earlier test of the same menu:
  [words for the menu and where people look](2026-12-20-rail-words-round-2-and-tree-tests.md).

The answers, the scripts and the transcript are not public.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-21, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
