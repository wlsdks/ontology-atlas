---
title: "An agent whose question no screen can show is ended"
doc_type: improvement
status: current
area: agents
date: 2026-12-22
result: "not measured; a reload no longer leaves agents that wait until the app quits"
---

# An agent whose question no screen can show is ended

## The problem

An agent asks the person before some steps, and the question stands on a card in a conversation. When
the page reloaded or its window closed, the conversation was gone and the agent was not. It waited for
an answer nobody could give, one more program after each reload, until the app quit.

## What we did

Atlas now remembers which window started each agent and which of its questions are open. On a reload, an
agent that waits for an answer or has nothing to do is ended. One in the middle of its work may finish.
It ends when it is done, or when it next asks. When a window closes, all its agents end.

The rules were in `acp/session/ending.rs`, which left with ACP on 2026-12-27. The file they came from had about 1,800 lines
and several jobs, so it was split by job first.

## What it saved

Not measured. Tests hold it: a waiting agent ends at the reload, a working one goes on.

## What we compared it with

Ending every agent on reload is simpler and throws away work. Bringing the conversation back after a
reload is better for the person. It needs the conversation to live outside the page, which is a later
slice, S16.

## What it can miss, and when to go back

The first version ended only agents that waited for an answer. Before the merge two more were found that
would have stayed until quit: one that finished its last work after the reload, and one whose start was
still under way when the page went.

The installed app was not tried for this change. When S16 lands, a reload should keep the conversation
instead, and this rule shrinks to closed windows.

## Where the idea came from

Our own reading of the code while the plan was written.

## Commits or pull requests

Pull request #4888 (`152001d570`, `4f919de4c8`, `e1e42af0e8`, `2c91260a75`, `ac3898537e`). Slice S02.
