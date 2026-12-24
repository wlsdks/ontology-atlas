---
title: "A read that failed ends no agent"
doc_type: improvement
status: current
area: agents
date: 2026-12-24
result: "in a model of 2,000 random scripts, lost waits 12,450 to 0 and false ends 6,695 to 0; not measured in the app"
---

# A read that failed ends no agent

## The problem

Monitor shows which agents work, wait for a person, or have ended. It guessed an end from one missing row.
So when the list of programs came late, an agent that still worked was drawn as ended. When an agent
program's own list of sessions failed, an agent that waited for its person was drawn as working. An agent
that ended while nobody looked was told nowhere.

## What we did

Rust already knew both facts and threw them away. It now keeps them:

- **The last word of each session.** It stands over a list that was not read, until the session uses a tool
  or ten minutes pass (`src-tauri/src/work_status/agent_sessions/held_list.rs`).
- **Who left a worktree, and whether the program ended.** Only a whole, new list of programs can change
  this (`src-tauri/src/work_status/agent_roll.rs`).

The page no longer decides anything from an absence.

## What it saved

Counted in a model and not in the app: 2,000 random scripts with single reads taken out, under the old rule
and the new one.

| | Old | New |
|---|---|---|
| Waits lost | 12,450 | 0 |
| Working programs drawn as ended | 6,695 | 0 |
| Ends with files left, not told | 65,819 | 0 |

The price: 387 of about 290,000 rows showed a wait that was already over, for 102 s at most.

## What we compared it with

The plan: two new crates, and one place in Rust that decides. That place could not know the first thing the
rule asks, an open question to the person, because the page still holds it. There would have been two
places that decide. What was wrong was not where the rule stands, but that an absence reached it.

## What it can miss, and when to go back

An agent that left before Atlas started is not told, and only the last 64 are kept. Session lists do not
exist on Linux and Windows. No real agent was watched with this.

Build the place in Rust when something must know of a waiting agent with no page open.

## Where the idea came from

Weighing the plan's step [once more before building it](../ways-of-working/a-step-is-weighed-again-before-it-is-built.md).

## Commits or pull requests

`0b2e7e8772`, `9d1762d758`, `cca537e6cf`, `2fbbba3a84`, not on `main` when this was written. The model's figures
come from the builder's report, which is not in the repository. Slice S09.
