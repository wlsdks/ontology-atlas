---
title: "Our own words beat a posing program, except on swaps"
doc_type: experiment
status: historical
area: product
id: 2026-12-26-the-seam-between-a-chat-and-its-agent
date: 2026-12-26
subjects:
  - conversation engine
  - terminal runner
method: trial
metrics:
  rows_true: 9
  rows_exact_protocol: 4
  rows_exact_own_words: 9
  runs_one_hook_lost: 17
  lost_runs_false_protocol: 5
  lost_runs_false_own_words: 0
  lost_runs_silent_protocol: 11
  lost_runs_silent_own_words: 0
  runs_two_hooks_swapped: 10
  swapped_runs_false_protocol: 2
  swapped_runs_false_own_words: 3
  repeated_false_claims_protocol: 4
  repeated_false_claims_own_words: 0
  recordings_replayed: 53
  recordings_different: 0
  attach_points: 2054
  runner_code_lines_protocol: 139
  runner_code_lines_own_words: 389
  vocabulary_code_lines: 219
  fold_code_lines: 858
  items_2000_ms_protocol: 33
  items_2000_ms_own_words: 13
  items_2000_ms_median_protocol_rerun: 29.75
  items_2000_ms_median_own_words_rerun: 10.44
  items_2000_allocations_k_protocol: 445
  items_2000_allocations_k_own_words: 271
  hook_ms: 4.6
  hook_ms_p95: 9.6
  resting_conversation_mb: 4.5
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 48
  load_avg_1m_start: 13.33
  load_avg_1m_max: 13.33
  concurrent_agent_sessions: 2
  worktrees: 13
  chip: "Apple M5 Pro"
  os: "macOS 27.2.1 (26B8132)"
  node: "v24.24.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "implementer: claude-opus-5-6 unrecorded; tech-writer: claude-opus-5-6 high"
  ci_runner: none
  base_commit: "9081dc8324e2e75a0892d8b16f925f23b20666c2"
links:
  - "commit 9265febcd0"
  - docs/experiments/2026-12-25-a-chat-panel-over-the-real-claude-code.md
---

# Our own words beat a posing program, except on swaps

## Question

Ontology Atlas is a desktop app that shows conversations with AI agents. Some speak a protocol to it. Others run in the
person's own terminal and report through **hooks**: small commands the agent starts at each event. What should
stand between a conversation and what runs its agent?

We chose our own small vocabulary over making the terminal pose as a protocol program. On one made-up task it showed 9
of 9 true rows, against 4. With one hook lost, 0 of 17 runs said something false, against 5. **With two hooks swapped
it did worse: 3 of 10 runs, against 2.** It also needs more code. No real agent program ran.

## Why it mattered

The *engine*, the part of Atlas that holds a conversation, knows only the protocol. The choice decides what a person
sees when a report is lost, late or repeated.

## Method

- **A, the posing program.** A *runner*, the code next to the agent, turns hooks into protocol lines for the unmodified
  engine.
- **B, our own words.** The runner says what is so now, about things with names ("this call has finished"). One *fold*,
  code that adds each word to the state so far, holds the result.
- **C, a separate state for terminals.** Judged by reading only.

One agent built A and B as a throwaway. Both played the same 23 steps, with two messages sent from Atlas, one typed in
the terminal and two permission questions. The hooks were hand-written from the public reference for Claude Code 2.1.358.

Then each hook but the first was lost in turn (17 runs), neighbours were swapped where one is a line of the agent's text
(10 runs), and every line to the engine or fold was said twice (1 run). A **false claim** is a wrong or repeated row, a
wrong order or a wrong standing, unless the row says it is uncertain.

A rerun gave the same counts; the environment above is the rerun's.

## Results

| | A | B |
|---|---|---|
| Exact rows, of 9 | 4 | **9** |
| Hook lost: runs with a false claim, of 17 | 5 | **0** |
| Hook lost: runs with no hint of the gap | 11 | **0** |
| Hooks swapped: runs with a false claim, of 10 | **2** | 3 |
| All said twice: false claims | 4 | **0** |
| Runner, lines of code | **139** | 389 |
| New shared code, lines | **0** | 219 vocabulary, 858 fold |

**Why A lost rows (shown).** The engine refused the second message because a turn was open. Words typed in the terminal
have no row. Three answers ran into one. In a separate test nothing answered Stop: the engine ordered the end of
the person's own program; B only pressed Escape.

**Why B is worse on swaps (shown).** Twice it put the message typed in the terminal on the wrong side of an answer. Once
it showed the last answer twice. A never shows that message, so cannot misplace it.

**The protocol fits B too.** We replayed 53 recorded conversations through B, plainly and with words repeated.
Rows, number of open questions and standing matched the present engine's: 0 differences. A reader joining at any of
2,054 points, over both passes, ended with the same page.

**Speed**, for 2,000 items and one reader:

| | A | B |
|---|---|---|
| Builder's run | 33 ms | 13 ms |
| Rerun, median of 9 (range) | 29.8 ms (26.8 to 68.6) | 10.4 ms (9.5 to 15.5) |
| Memory allocations | 445 thousand | 271 thousand |

A's time leaves out translating the hooks; B's includes it.

**Other costs, B only.** Ten resting conversations of 2,000 items used 0.00 s of processor time in 20 s and held 4.5 MB
each. From a hook's start to its row took a median of 4.6 ms, 95 % under 9.6 ms; three reruns gave medians of 4.4, 4.4
and 8.3 ms, the last unexplained. Each hook starts two processes; a version with one took 2.9 ms. Copying the state for
a new reader took 0.3 ms, writing it as 3 MB of JSON about 3 ms.

## What we changed

B was chosen. Nothing shipped: this fold is **not product code** and will not be merged. The swap fault is open. B
folds a protocol conversation twice until turns and questions leave the present engine.

To check again at `9265febcd0`: `cargo test -p turn-engine -- --nocapture`, then
`cargo run --release --example seam_cost -p turn-engine`. Real hooks that often swap would weaken this result.

## What it does not show

- **Real hooks.** [An earlier trial](2026-12-25-a-chat-panel-over-the-real-claude-code.md) used them but reports no
  swaps or losses, so their frequency is unknown.
- **A second task**, or two faults at once.
- **A neutral judge.** One agent built both and wrote the task and the checker. A better runner for A might repair some
  losses.
- **That a gap is explained.** Any mark of doubt counted as a hint. A's joined answers did not count as false.
- **B reading the protocol alone.** The recordings reached it through the present engine.
- **The app.** No page, battery or real sleep was tested.
- **A quiet machine.** Other work ran; the builder's load is unknown.

## Sources

- Commit `9265febcd0`, kept by the closed pull request #5363 (`git fetch origin pull/5363/head`): tests print the counts, `seam_cost` the times and memory.
- The builder's report: first times, code lines without blanks and comments.
- The rerun: one test run, three `seam_cost` runs, and a test run printing every row.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
