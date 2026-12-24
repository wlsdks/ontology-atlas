---
title: "An agent's answer is drawn a few times a second, not once for each piece"
doc_type: improvement
status: current
area: agents
date: 2026-12-24
result: "an 18 s answer: from 12.5 s of processor time to 5.7, and from 6.3 to 1.3 in a closed panel"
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

Processor time of the app's three processes in the real app, while a stand-in agent sent 100 map
writes and then an answer in about 700 pieces over 18 s. One run each on an 18-core Mac in use
(2026-12-24):

| Panel | Before | After |
|---|---|---|
| Open | 12.5 s | 5.7 s |
| Closed | 6.3 s | 1.3 s |

At rest the app used almost nothing, before and after. In the unit test's imitation of a browser,
the stored results read during 400 pieces fell from 41,300 to 400.

## What we compared it with

Drawing once per frame. A 120 Hz display would still ask for 120 drawings a second.

## What it can miss, and when to go back

Text appears up to 50 ms later. If an answer looks jerky, `TEXT_DRAW_MS` and `REVEAL_STEP_MS` are
the two values to lower.

## Where the idea came from

Our own profile.

## Commits or pull requests

The pull request that added this file.
