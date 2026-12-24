---
title: "An agent's answer is drawn a few times a second, not once for each piece"
doc_type: improvement
status: current
area: agents
date: 2026-12-24
result: "400 pieces of an answer: from 4.3 s of processor time to 0.9, and to 0.4 in a hidden panel"
---

# An agent's answer is drawn a few times a second, not once for each piece

## The problem

An agent sends its answer in small pieces. Each piece made the panel go over the whole conversation:
group the rows, count what the turn wrote and, for that, read the stored result of every finished
map write again. A panel put away did the same work, so the cost grew with the number of agents at
work. The typing effect also read the growing paragraph's Markdown again at every frame.

## What we did

A piece that joins a row waits up to 50 ms for the next ones, 500 ms in a panel put away. A new row,
a tool call, a question and the end of a turn are drawn at once, with the text before them. The
typing effect steps about 30 times a second and rests where nobody sees it. What a finished call
wrote is read once. The code is in `src/features/acp-session/model/use-acp-session.ts`,
`src/shared/lib/agent-chat/use-typewriter-reveal.ts` and
`src/widgets/acp-chat-panel/ui/turn-activity.ts`.

## What it saved

One turn with 100 finished map writes, then 400 pieces of text 10 ms apart, one run each on an
18-core Mac in use, in the test browser imitation (2026-12-24):

| Panel | Processor time | Stored results read |
|---|---|---|
| Shown, before | 4,285 ms | 41,300 |
| Shown, after | 890 ms | 400 |
| Put away, before | 4,464 ms | 41,900 |
| Put away, after | 390 ms | 400 |

Painting in the real app was not measured.

## What we compared it with

Drawing once per frame. A 120 Hz display would still ask for 120 drawings a second.

## What it can miss, and when to go back

Text appears up to 50 ms later. If an answer looks jerky, `TEXT_DRAW_MS` and `REVEAL_STEP_MS` are
the two values to lower.

## Where the idea came from

Our own profile.

## Commits or pull requests

The pull request that added this file.
