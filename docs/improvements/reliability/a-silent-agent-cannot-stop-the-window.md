---
title: "An agent that stops reading can no longer freeze the app"
doc_type: improvement
status: current
area: agents
date: 2026-12-15
result: "a frozen window became a message after at most 45 s"
---

# An agent that stops reading can no longer freeze the app

## The problem

The app hands lines to an agent program through a pipe, which holds 64 KiB on macOS. If the agent
stops reading and a line is longer, the writer waits. The writer was the thread that draws the
window, so the whole app stood still until the agent ended. Git had the same fault in the other
direction: more than 64 KiB of output waited until a limit of 120 s.

## What we did

Each session has one thread of its own that writes, fed by a short queue. A send waits at most 45 s
and then says that the agent is not responding. A line that was given up is not written later. For
Git, both outputs are read while it runs.

## What it saved

With a stand-in that reads nothing, a line of 1 MiB held the window for the whole 5 s we watched, in
5 of 5 runs. A line of 1 KiB passed at once, which is why nobody had noticed (2026-12-15).

## What we compared it with

No other way was recorded.

## What it can miss, and when to go back

45 s is long for a person. It equals the limit the screen already used for other calls. A test now
wants a reason for each command that stays on the window's thread.

## Where the idea came from

A known property of pipes; our own reproduction.

## Commits or pull requests

Commit `0dfa0c4345`; pull request 2056 for Git.
