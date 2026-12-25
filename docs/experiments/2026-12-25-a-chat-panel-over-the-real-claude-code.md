---
title: A panel over Claude Code holds, with one hidden question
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

# A panel over Claude Code holds, with one hidden question

## Question

Can a chat panel stand over the unmodified Claude Code, which keeps running in its terminal, and carry the whole
conversation through hooks? It held: of 370 messages, answers and permission questions, 1 needed the terminal
because no hook told of it. But one kind of question breaks a rule of the plan. When a background agent asks, the
terminal shows nothing while the hook waits.

## Why it mattered

The plan promises that the terminal never waits for the panel: if Atlas is slow, hidden or gone, a person can still
answer in the terminal. The parts had worked on Linux. A Mac, the Korean input method, long waits and background
agents were open.

## Method

Claude Code 2.1.358 ran unmodified, on a person's plan, in a pseudo-terminal. A settings file given with
`--settings` for that run named the hooks.

- **Part 1** went through the cases in the first table.
- **Part 2** counted messages, answers and permission questions, and how many needed the terminal because no hook
  told of them.

Two pass lines were fixed before the runs and never changed: a hook costs at most 5 ms for each line, and at most 1
in 20 of at least 100 messages and answers needs the terminal.

**No person typed.** The trial made system key events and handed them to its own window; the Korean input method of
macOS made the letters.

Environment: one Mac, one evening, on battery, with other agent sessions at work. The load in the frontmatter
covers the whole evening. The models' effort settings were not recorded.

## Results

| Case | What happened |
|---|---|
| Message, answer by line, allow, refuse with a reason, choice, stop, second message while working | as on Linux; the text put together from the pieces equals the transcript |
| The terminal answers first, Yes or Escape | the hook's late answer changed nothing |
| Nobody answers, default timeout | the hook ends at 600 s; the question stays in the terminal and Yes works there |
| Nobody answers, timeout of 86,400 s | the hook's answer still counted after 640 s and after 3,660 s; the question stood in the terminal all the time |
| Approval of a plan | arrives as `PermissionRequest` with the plan's text; answered from the hook |
| **A background agent asks** | **the hook is told and Allow works, but the terminal shows no question while the hook waits** |
| Picture from the clipboard | Ctrl-V in the terminal; the event carries it and the model named the colour |
| Hooks off | the terminal works, 0 events |
| The person's own hooks and status line beside ours | both run |

**The hidden question (shown).** We looked at the terminal 10, 30 and 60 s into the wait: no question, and no
notification event. It appeared 0.1 s after the hook ended, so the waiting hook holds it back. Why this differs from
a question of the main conversation is unknown.

| Pass line | Measured | Passed |
|---|---|---|
| Hook cost, at most 5 ms | 3.3 ms, p95 3.75 ms, with `/bin/sh` and its built-ins | yes |
| The same through a socket with `nc` | 4.1 ms, p95 4.5 to 5.4 ms | yes, narrowly: the p95 passed 5 ms once |
| At most 1 in 20 needs the terminal | 1 of 370 | yes |

**The 370** are 58 messages in, 67 messages out and 245 permission questions. The one exception was the question
whether to trust a folder. It sends no event, and its preselected answer is "No, exit". The background agent's
question is not counted as an exception, because a hook did tell of it: the count and the broken rule measure
different things.

**Korean (shown).** In our terminal page, xterm.js used alone broke the text before it reached Claude Code. With
the rule for typed text that Atlas already has, the hook heard five sentences letter for letter. That was one
message.

## What we changed

The figures went into the plan's research file and the plan was revised, both in the pull
request that brought this post. The rule
about the terminal now names the background agent's question as its exception. Nothing was built.

The verdict is `inconclusive`: both pass lines held, but one case contradicts the plan and no person's working day
was measured.

## What it does not show

- **A person's day.** Part 2 was 25 runs by scripts, mostly tool permissions from
  [the trial of a hand for apps](2026-12-25-a-hand-for-the-app-you-build.md). A person asks other things.
- **A person's typing.** Every key was an event made by the trial, and Korean rests on one message.
- **Waits beyond 3,660 s.** The longer timeout was set, not waited out.
- **Spread.** How often each case ran was not noted, nor whether 3.3 and 4.1 ms are means or medians.
- **Other machines and versions.** One Mac, one version of Claude Code.

The result holds for Claude Code 2.1.358. After an update, let a background agent ask for a permission while a hook
waits, and look at the terminal: a question there means that this finding is out of date.

## Sources

- The trial session's facts file of 2026-12-25: every figure above. The hook's raw
  events held the words of the test messages while the trial ran. Only counts were kept; the events were deleted with
  the trial's folder.
- Pull request #5285: the plan and its pass lines, before the runs.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
