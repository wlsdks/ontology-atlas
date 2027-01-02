---
title: Hooks carried a chat with Claude Code, but hid a background agent's question
doc_type: experiment
status: historical
area: agents
id: 2026-12-25-a-chat-panel-over-the-real-claude-code
date: 2026-12-25
subjects:
  - chat panel over a terminal
  - Claude Code hooks
method: trial
metrics:
  runs: 25
  messages_in: 58
  messages_out: 67
  permission_questions: 245
  needed_terminal_without_hook: 1
  hook_ms: 3.3
  hook_ms_p95: 3.75
  hook_socket_ms: 4.1
  hook_socket_ms_p95_max: 5.4
  hook_answer_counted_after_s: 3660
verdict: inconclusive
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: 5.7
  load_avg_1m_max: 11.8
  concurrent_agent_sessions: 7
  worktrees: 9
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: claude-opus-5-6 unrecorded; cases: claude-sonnet-5-6 unrecorded; waits: claude-haiku-5-5 unrecorded; typing: claude-haiku-5-5 unrecorded"
  ci_runner: none
  base_commit: "7d7c8d4e5143a9f9e0b2554ddd6a6108a94a172a"
links:
  - https://github.com/wlsdks/ontology-atlas/pull/5285
---

# Hooks carried a chat with Claude Code, but hid a background agent's question

## In short

We want to put a chat panel over Claude Code while it runs, unchanged, in its own terminal. The question was whether
hooks, small commands that Claude Code calls when something happens, can carry the whole conversation. Of 370
messages, answers and permission questions, 1 had to be answered in the terminal because no hook was told of it. But
one kind of question breaks a promise of our plan, that the person can always answer in the terminal. When a
background agent asks for a permission, the terminal shows nothing while our hook waits.

The plan now names that exception. Nothing is built. Scripts typed, on one Mac in one evening, so a person's working
day is not measured.

## Why we asked

Our plan for a chat panel promises that the terminal never waits for the panel. If Atlas is slow, hidden or gone, the
person can still answer in the terminal. Atlas, in full Ontology Atlas, is our desktop app, in which people and AI
agents keep one map of a codebase.

The parts had worked on Linux. Nobody had tried them on a Mac, with the Korean input method, over long waits or with
background agents.

## How we tested

Claude Code can run a small command of ours, called a hook, whenever something happens. A hook hears the event, and it
can also answer a permission question. Claude Code 2.1.358 ran unchanged, on a person's plan, in a terminal made by
our trial. A settings file, given with `--settings` for that run, named the hooks.

In the first part we went through single cases, such as a refusal or a picture from the clipboard. In the second part
we counted messages, answers and permission questions, and noted how many needed the terminal because no hook had told
of them.

We fixed two conditions before the runs and never changed them. A hook may cost at most 5 ms for each line that it is
called for. And of at least 100 messages and answers, at most 1 in 20 may need the terminal.

No person typed. The trial made key events of the system and gave them to its own window, and the Korean input method
of macOS turned them into letters.

**Environment.** One Mac with an Apple M5 Pro (18 cores, 64 GB) and macOS 27.3, on battery, for one evening. Seven
agent sessions were open. Over the whole evening the 1-minute load was 5.7 at the start and 11.8 at most. The cases
ran on `claude-sonnet-5-6`, the waits and the typing on `claude-haiku-5-5`. Their effort was not recorded.

## What we found

### Both conditions were met

The times are those of one hook for one line. The last row counts messages, answers and permission questions:

| Condition | Measured | Met |
|---|---|---|
| A hook costs at most 5 ms a line | 3.3 ms, and 3.75 ms at the 95th percentile, with `/bin/sh` and its built-in commands | yes |
| The same, sent through a socket with `nc` | 4.1 ms, and 4.5 to 5.4 ms at the 95th percentile | yes, narrowly: the 95th percentile passed 5 ms once |
| At most 1 in 20 needs the terminal | 1 of 370 | yes |

The 370 are 58 messages to the agent, 67 messages from it and 245 permission questions. The one exception was the
question whether to trust a folder. It sends no event, and the answer selected beforehand is "No, exit".

### A background agent's question is missing from the terminal while a hook waits

We let a background agent ask for a permission and looked at the terminal while the hook waited:

| Where | What happened |
|---|---|
| The hook | It was told of the question, and an Allow from there worked |
| The terminal after 10, 30 and 60 s | No question, and no event for a notification |
| The terminal 0.1 s after the hook had ended | The question appeared |
| What the plan had promised | The person can answer in the terminal at any time |

The question came as soon as the hook had ended, so it is the waiting hook that holds it back. We do not know why this
differs from a question of the main conversation.

This case does not count against the 1 in 370, because a hook did tell of it. The count and the broken promise measure
different things.

### The other cases held

- When the terminal answered first, with Yes or Escape, a later answer of the hook changed nothing.
- When nobody answered, the hook ended after 600 s, which is the default. The question stayed in the terminal, and Yes
  worked there.
- With a limit of 86,400 s, an answer of the hook still counted after 640 s and after 3,660 s. The question stood in
  the terminal all that time.
- With hooks turned off, the terminal worked and we heard no events.

Korean text needed a rule for typed text that Atlas already had. In our terminal page, the library xterm.js used alone
broke the text before it reached Claude Code. With that rule, the hook heard five sentences letter for letter. They
were one message.

## What we changed

We built nothing. Pull request #5301, which also brought this post, put the figures into the research file of the plan
and revised the plan. The promise about the terminal now names the background agent's question as its exception.

We call the result inconclusive. Both conditions were met, but one case contradicts the plan, and no person's working
day was measured.

## What this does not show

- A person would ask other things. The second part was 25 runs by scripts, mostly tool permissions from [the trial in
  which an agent pressed a desktop app](2026-12-25-a-hand-for-the-app-you-build.md).
- A person's own typing is not covered. Every key was an event made by the trial, and Korean rests on one message.
- Nobody waited longer than 3,660 s. The longer limit was set and not waited out.
- We did not note how often each case ran, or whether 3.3 and 4.1 ms are means or medians.
- It was one Mac and one version of Claude Code.

The result holds for Claude Code 2.1.358. After an update, let a background agent ask for a permission while a hook
waits, and look at the terminal. A question there means that this finding is out of date.

## Details

The remaining cases of the first part:

| Case | What happened |
|---|---|
| A message, an answer line by line, allow, refuse with a reason, a choice, stop, and a second message while the agent works | As on Linux. The text put together from the pieces equals the transcript |
| The approval of a plan | It arrives as `PermissionRequest` with the text of the plan, and the hook can answer it |
| A picture from the clipboard | Ctrl-V in the terminal. The event carries it, and the model named its colour |
| The person's own hooks and status line beside ours | Both run |

## Sources

- The facts file of the trial of 25 December 2026, for every figure above. It is not public. The raw events of the
  hook held the words of the test messages while the trial ran. We kept only counts, and the events were deleted with
  the trial's folder.
- Pull request #5285: the plan and its two conditions, before the runs. Pull request #5301: what changed afterwards.

Written by AI agents from the sources above.

This post describes our code and our ways of working as they were on 2026-12-25, except where it names a later day.

Text CC BY 4.0; code MIT.

Reworded (2027-01-02): the first version is in the repository's history.
