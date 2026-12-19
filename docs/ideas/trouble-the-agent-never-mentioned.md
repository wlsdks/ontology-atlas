---
title: Trouble the agent never mentioned
doc_type: idea
status: draft
area: harness
date: 2026-12-19
description: "Harness finds what agents quietly worked around in sessions that ended well, and groups it by the thing that caused it."
---

# Trouble the agent never mentioned

## Person and moment

A developer runs several agents a day and reads their closing reports: done, all checks pass. The work
is right, so nothing looks wrong. But four agents today met the same broken helper and each found a way
around it. The person never hears of it and pays every day in minutes and tokens. The moment is the
weekly look at Harness › Improve, when they ask what would make the next week easier.

It happened here. An out-of-date helper program made each test that used it wait 15 to 30 seconds
(`docs/engineering/verification-techniques.md`, "A stale helper program is rebuilt before the tests").
Agents waited and went on. It was found while looking for something else.

## Problem

A report says whether the task was finished, not what it cost. The better the agent, the better it
hides a broken tool. Asking "did you have trouble?" gets a yes or no with nothing in it. Improve looks
at seven habits of the person and the agent. None of them points at a *thing* that is broken.

## Idea

One more kind of finding in Improve, not a new screen: "**mcp build** failed in 6 of your last 20
sessions. All 6 finished another way. About 40 minutes." It names the thing, the number of sessions,
the time, and one press that asks an agent to repair the cause.

Found by counting, with no model: the same command, tool or hook fails or runs far over its usual
time, in at least three sessions, and the session goes on to do the work another way or repeats it.
Sessions that ended badly count too, but they already get attention.

Improve keeps numbers, times and the names of tools and hooks today, never what was written. This
needs the first word or two of a command as well (`pnpm test`, `cargo build`), never its arguments,
because they can hold names and paths. That is a wider read and needs its own line in Improve's
written exception and in the notice shown before its first check.

## What is new

Read on 2026-12-19. Kent C. Dodds describes agents that finish while working around a failing test or a
missing page, and has his agents file reports about it, which another agent groups; one report was
about a test run of 17 minutes
([Closing the Agentic Loop](https://ai.engineer/talks/Zo4hSRXD1Ww-closing-agentic-loop), AI Engineer
Code Summit 2026). That depends on the agent noticing and telling. Counting from the session's own
record does not, works for sessions already past, sends nothing, and groups by cause. We did not look
for other tools that count this way.

## What would prove it wrong

- **Nothing repeats.** Over 30 days of this repository's sessions, fewer than three causes appear in
  three or more sessions each. Cheap to count before building; not done yet.
- **Failure is normal work.** A test that fails while someone writes it is not trouble. If a reader
  calls more than one in four findings ordinary, the rule is too loose. Failures of a command whose
  own files the session was changing must be left out first.
- **The old example is not found.** Run on the sessions of the days with the stale helper, it must
  name the helper. If it does not, it would have missed the case it was made for.
