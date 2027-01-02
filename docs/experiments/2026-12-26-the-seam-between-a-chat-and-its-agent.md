---
title: Our own message format kept all 9 rows of a test chat; imitating a protocol kept 4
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

# Our own message format kept all 9 rows of a test chat; imitating a protocol kept 4

## In short

Our app shows a conversation with a coding agent that runs in a person's terminal. We had to choose how the agent's
reports reach that conversation: dressed up as a protocol the app already knew, or in a small message format of our
own. We built both as throwaway code and ran one made-up task. Our own format showed all 9 rows of the conversation
correctly, the disguise only 4. When one report was lost, our format said nothing false in any of 17 runs, and the
disguise did in 5.

We chose our own format, although it needs more code and did worse when two reports arrived swapped: 3 of 10 runs
against 2. No real agent took part.

## Why we asked

Agents reach the conversations in our desktop app, Ontology Atlas, in two ways. Some speak a protocol with it, a fixed
set of messages for such programs. Others run in the person's own terminal and report through **hooks**, small
commands that the agent starts at each event.

Hooks can be lost, late or repeated. The part of the app that holds a conversation knew only the protocol. What stands
between it and the hooks decides what a person sees when something goes wrong.

## How we tested

One agent built two versions:

- **The disguise.** Code next to the agent turns hooks into lines of the protocol, and the app's conversation code stays
  as it is.
- **Our own format.** The code next to the agent says what is true now about things with names, for example "this call
  has finished". Shared code adds each message to the state so far.

We judged a third way, a separate state for terminal agents, by reading only.

Both versions played the same 23 steps. A correct app shows them as 9 rows, one for each entry of the conversation.
Two messages were sent from the app, one was typed in the terminal, and the agent asked for permission twice. We wrote
the hooks by hand from the public reference for Claude Code 2.1.358.

Then we broke the reports on purpose. We dropped each hook but the first, one in each run (17 runs). We swapped
neighbours where one of them is a line of the agent's text (10 runs). And we said every message twice (1 run). A
**false claim** is a wrong or repeated row, a wrong order or a wrong state, unless the row says that it is uncertain.

**Environment.** A Mac with an Apple M5 Pro (18 cores, 48 GB), macOS 27.2.1 and Rust 1.100.1, with a load average of
13.33 and 2 agent sessions. These values belong to a second run of everything, which gave the same counts. The load
during the first is unknown. The builder ran on `claude-opus-5-6`.

## What we found

Our own format was better in every test but the swaps, and it costs more code. The better value of each row is in
bold:

| | Disguise | Our own format |
|---|---|---|
| Rows shown exactly, of 9 | 4 | **9** |
| A hook lost: runs with a false claim, of 17 | 5 | **0** |
| A hook lost: runs without any hint of the gap | 11 | **0** |
| Two hooks swapped: runs with a false claim, of 10 | **2** | 3 |
| Everything said twice: false claims | 4 | **0** |
| Code next to the agent, lines | **139** | 389 |
| New shared code, lines | **0** | 219 for the messages, 858 for the state |

### Why the disguise lost rows

Our data show why. The app sent a second message, which should have got a row. The conversation code refused it
instead, because in its view a turn of the agent was still open. Words typed in the terminal had no row at all, and
three answers ran into one.

In a separate test, the app sent Stop and the agent did not answer. With the disguise, the conversation code then
ordered the program in the person's own terminal to end. With our format, the app only sent that program the Escape
key.

### Why our format did worse on swaps

Our data show this cause too. Twice our format put the message typed in the terminal on the wrong side of an answer,
and once it showed the last answer twice. The disguise never shows the typed message, so it cannot misplace it.

### Recorded protocol conversations fit our format too

We replayed 53 recorded conversations through our format, once plainly and once with messages repeated. The rows, the
number of open questions and the state were the same as in the app's present code every time. A page opened partway,
at any of 2,054 points over both passes, ended with the same content.

### Our format was faster

This is the time to put together a conversation of 2,000 items for one open page:

| | Disguise | Our own format |
|---|---|---|
| The builder's run | 33 ms | 13 ms |
| Second run, median of 9 (range) | 29.8 ms (26.8 to 68.6) | 10.4 ms (9.5 to 15.5) |
| Memory allocations | 445 thousand | 271 thousand |

The time of the disguise leaves out the translation of the hooks, and ours includes it.

## What we changed

We chose our own format. Nothing shipped with it: the code of this test is not product code and will not be merged.
The fault with swapped reports is open. When we chose, the app's own code kept a list of turns and questions. As long as it did, a conversation that used the
protocol would be put together twice, once there and once in our format. That code was removed later the same day
(9bedcce429).

## What this does not show

- We do not know how often real hooks are lost or swapped.
  [An earlier trial](2026-12-25-a-chat-panel-over-the-real-claude-code.md) used real ones but reports neither. If they
  often swap, this result is weaker.
- We did not try a second task, or two faults at once.
- One agent built both versions and wrote the task and the checks. A better disguise might repair some of its losses.
- Any mark of doubt counted as a hint, so a hint may not explain the gap. The joined answers of the disguise did not
  count as false.
- The recordings reached our format through the app's present code, so it has not read the protocol alone.
- We did not test the screen itself, the use of battery, or a Mac that really goes to sleep.
- Other work ran on the Mac.

## Details

Other costs, measured for our own format only:

- Ten resting conversations of 2,000 items used 0.00 s of processor time in 20 s and held 4.5 MB each.
- From the start of a hook to its row took 4.6 ms in the median, and 95% took under 9.6 ms. Three more runs gave
  medians of 4.4, 4.4 and 8.3 ms. We cannot explain the last. Each hook starts two processes, and a version with one
  took 2.9 ms.
- Copying the state for a newly opened page took 0.3 ms. Writing it as 3 MB of JSON took about 3 ms.

To check the result again at commit 9265febcd0, run `cargo test -p turn-engine -- --nocapture` and then
`cargo run --release --example seam_cost -p turn-engine`.

## Sources

- Commit 9265febcd0, kept by the closed pull request #5363 (`git fetch origin pull/5363/head`). Its tests print the
  counts, and `seam_cost` prints the times and the memory.
- The builder's report, which is not public: the first times, and the lines of code without blanks and comments.
- The second run: one run of the tests, three of `seam_cost`, and one that printed every row.
- Commit 9bedcce429, for the removal of the code that spoke the protocol.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-26, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
