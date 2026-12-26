---
title: "A stop passes everything that waits in a conversation"
doc_type: improvement
status: historical
area: agents
date: 2026-12-25
result: "not measured in time; reviews found 12 faults and then 6, and 10,001 random plays sent no Allow that should not have gone"
---

# A stop passes everything that waits in a conversation

**No longer in use.** On 2026-12-26 Atlas dropped the agent protocol this was built on, before the new path was on for
anyone, and deleted it ([migration.md](../../architecture/migration.md), S16).

## The problem

A stop that stands in line behind an agent's output comes too late. A question whose check never
answers holds up all that follow.

## What we did

[The task that owns a conversation](a-conversation-with-an-agent-can-live-in-the-app.md) has one mailbox, read in
this order:

1. a mark that says "stop" or "ask before every write", which nobody waits to set;
2. what the person and the app send;
3. what the agent says, of which eight lines may wait.

These waits have an end:

| Waiting for | At most | Then |
|---|---|---|
| the check of a request, or its line in the log | 10 s | the person is asked |
| the copy that makes a turn undoable | 30 s | the turn's writes ask |
| a stopped turn to end | 5 s | the program is ended |
| a change of the agent's mode | 5 s | the turn is stopped |

In `src-tauri/crates/`: `actor-kit/src/mailbox.rs` and, for the times, `turn-engine/src/limits.rs`.

## What it saved

Not measured.

## What we compared it with

No comparison with the page. An independent reviewer tried to break the task twice:

- **12 faults.** A conversation could get stuck or be tied to the wrong program.
- **Then 6 smaller ones.** A stop no longer counted when its answer was lost.

In the second look, 10,001 random plays sent no Allow after a stop, or while every write asks. Each repair
has a test that fails without it.

## What it can miss, and when to go back

- A turn has no limit, and an open question waits for the person.
- A stop cannot take back an Allow the agent already has.
- The random plays are not in the repository.

It is off by default, and a signed-in Claude was not tried. Look again if a stop ever waits for output.

## Where the idea came from

Notebook programs send stop on a channel of its own (`docs/architecture/processes.md`, section 4).

## Commits or pull requests

#5255, whose text has the counts: `f5b0de2d02`, `9311cb707c` (first review), `a04d31a701` (second). Slice S16.
