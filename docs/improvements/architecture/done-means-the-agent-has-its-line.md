---
title: "A request is called done only once the agent has it"
doc_type: improvement
status: historical
area: agents
date: 2026-12-25
result: "not measured; the crash test of every act found requests logged as done that no agent had"
---

# A request is called done only once the agent has it

**No longer in use.** On 2026-12-26 Atlas dropped the agent protocol this was built on, before the new path was on for
anyone, and deleted it ([migration.md](../../architecture/migration.md), S16).

## The problem

Whatever a person or a rule sets going passes [one door](a-change-is-written-down-before-it-is-made.md), which
writes a line before and a line after. After a crash, that log says what happened.

Sending a request to an agent was called done when the conversation had taken it. The request could then still
wait to be written to the agent. If Atlas ended there, the log was not true.

## What we did

A test already ended a real program at each step of every act (a change that passes the door) and compared the
log with what had happened. We added the five acts of a conversation: start, ask, choose, answer, end. The test
found the fault for a request and for an answer.

The conversation now reports what became of each line:

- **written**: the act is done;
- **lost**: the log says that the result is unknown;
- **never sent**, because the turn ended first: the act says so.

The line also names the agent program and marks the project, without its path. The code is in
`src-tauri/crates/agent-hosting/src/acp/conversations/operations/`.

## What it saved

Not measured. The fault never reached a person: no page used these acts yet.

## What we compared it with

The commit names no alternative.

## What it can miss, and when to go back

- "Written" means that the agent's input took the line. It does not mean that the agent read it or did the work.
- Stop has no line in the log, because it must work on a full disk. Its result shows in the conversation.
- The test uses a stand-in agent. The new path is off by default, and a signed-in Claude was not tried.

Look again if the log and the conversation ever disagree.

## Where the idea came from

Our own crash test. The plan had this rule for the next slice (S17); the test brought it forward.

## Commits or pull requests

`aa09372429` (the crash test, #5207), `6ea38238d8` (the repair, #5264). `d5f235a607` (one more test) was not
on `main` when this was written. Slice S16.
