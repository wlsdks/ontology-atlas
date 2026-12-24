---
title: "Four fifths of the wait was for a press"
doc_type: experiment
status: historical
area: product
id: 2026-12-24-four-fifths-of-the-time-was-waiting-for-a-press
date: 2026-12-24
subjects:
  - agent permission question
  - wiki writing
  - missing-parts check
method: trial
metrics:
  runs_per_arm: 1
  permission_questions_before: 5
  permission_questions_after: 0
  turn_s_before: 486.3
  turn_s_after: 74.8
  permission_wait_s_before: 383.9
  permission_wait_s_median: 73.0
  permission_wait_share_pct: 79
  agent_s_before: 102.4
  control_turn_s_before: 16.6
  control_turn_s_after: 15.2
verdict: adopted
environment:
  cpu_cores: 18
  performance_cores: 6
  memory_gb: 64
  load_avg_1m_start: 67.03
  load_avg_1m_max: 78.06
  concurrent_agent_sessions: none
  worktrees: none
  chip: "Apple M5 Pro"
  os: "macOS 27.3 (26C62)"
  node: "v24.16.0"
  pnpm: "10.34.9"
  rustc: "1.100.1 (20ddd0171 2026-11-25)"
  models: "lead: opus unrecorded; implementer: opus high; app-agent: opus unrecorded"
  ci_runner: none
  base_commit: "d412d24a00cded97dbd905e370a88f4b67428a89"
links:
  - docs/experiments/2026-12-24-green-tests-then-the-built-app.md
---

# Four fifths of the wait was for a press

## Question

An agent wrote five wiki pages from six files in 4 min 29 s. On a later build
it took 53 s. Did the agent get faster? Mostly not. In three jobs together,
384 of 486 seconds (79%) were spent waiting for somebody to press "Allow
once". With no such question left, the same jobs took 75 seconds.

## Why it mattered

Our first notes put it as a drop from more than five minutes to less than one.
That reads like a speed gain in the agent. A slow agent and a waiting agent
need different work.

## Method

The desktop app has a chat in which an agent works on a folder. The agent may
read files freely. A shell command stops until the person allows it.

The lead, itself an AI agent, drove a built app with a script. It ran three
jobs on early builds and again about four hours later on builds that had the
fixes. A fourth job, a report from a question, asked for no permission on
either build, so it serves as the comparison. The model was `claude-opus-5-6`
and the folder a made-up online shop.

The agent's own log times every step. "Waiting" is the time from the moment
the agent asked to run a command until its result came back. That includes
running the command, which we did not time apart.

**Environment:** one 18-core Mac, shared with other builds. The 1-minute load
was read by other commands at the time: 67 at the start, 31 to 76 during the
early runs, 71 to 78 during the later check, not during the later wiki run. The base commit is that of the
early wiki build; the early check ran on `a78789f716`, the later builds were
`65ffe2242a` and `860d02aca4`.

## Results

One run each, in seconds.

| Job | Early: whole | Early: waiting | Early: agent | Later: whole |
|---|---|---|---|---|
| Explain changed code | 112.2 | 94.5 | 17.7 | 14.6 |
| Propose a corrected sentence | 107.9 | 90.1 | 17.8 | 13.5 |
| Write pages from six files | 266.2 | 199.3 | 66.9 | 46.7 |
| **Sum** | **486.3** | **383.9** | **102.4** | **74.8** |
| Report from a question (comparison) | 16.6 | 0 | 16.6 | 15.2 |

The five questions waited 62.5, 63.8, 73.0, 90.1 and 94.5 s. No later run
asked one.

**What the agent wanted.** In the wiki job it asked for three commands. The
first listed the files and worked out their digests, a short code that shows
whether a file changed. The second checked how a file name was spelled. The
third respelled names in its own pages, to get round
[a fault in the app](2026-12-24-green-tests-then-the-built-app.md). The two
check jobs each asked for one command that only read: digests, the history,
a search.

All five pages existed 2 min 1 s after the request. The rest of the 4 min 26 s
went into checking them, and mostly into the second and third question.

## What we changed

- The app works out the digests itself and sends them with the wiki request,
  which says that no command is needed (`32001c19b8`).
- The two check requests ask the agent to use its file-reading tools
  (`f28ca26090`).
- The name fault is fixed (`01d0da0ef5`).
- When an agent does wait, the wiki's list now says so and leads to the
  question. Before, it said "writing".

No permission was widened. A shell command still asks.

What we now believe: before making an agent faster, count the times it stops
for a person. Send what it would have asked a command for.

## What it does not show

- **How long a person takes.** The driver was a script that looked back after
  fixed pauses of 45 to 60 s. Someone at the screen may answer at once;
  someone in another window, much later. The number of questions is
  the finding, not the seconds.
- **That the agent itself got faster.** Its own time fell from 102.4 to 74.8 s,
  but the later runs continued the same conversation. It had read these files
  before.
- **Which change removed which question.** They came together, with newer code
  from `main`.
- **A stable figure.** One run per cell. We do not know the spread.
- **That no question will come back.** The request asks the agent not to use
  commands. It does not stop it.

To see whether this still holds, write pages from six new files in a new
conversation and count the permission questions.

## Sources

- The agent's own session log, kept by the test app: start, end and command
  times of each job, summed by a script.
- The app's record in the wiki folder: the 4 min 29 s and 53 s, from the press
  to the finished run.
- The app's pictures: the commands asked for.
- The working session's transcript: the driver's pauses and the load readings.
- Bodies of the commits named above.

Written with AI agents; edited by the maintainer.

Text CC BY 4.0; code MIT.
