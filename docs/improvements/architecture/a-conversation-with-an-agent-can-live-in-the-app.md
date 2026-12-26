---
title: "A conversation with an agent can live in the app and not in the page"
doc_type: improvement
status: historical
area: agents
date: 2026-12-25
result: "not measured in time; a reload keeps the conversation and its open question. Off by default"
---

# A conversation with an agent can live in the app and not in the page

**No longer in use.** On 2026-12-26 Atlas dropped the agent protocol this was built on, before the new path was on for
anyone, and deleted it ([migration.md](../../architecture/migration.md), S16).

## The problem

The page held the conversation with a coding agent (Claude Code, Codex). A reload lost it, and with no page
nothing could be asked. The page also decided which requests go without a card.

## What we did

One task in the app's Rust process now owns each conversation. Nothing else changes its state: what was
said, the open turn (the work for one message) and the open questions.

The page draws from a stream: the conversation as it stands, then each change. At most 256 KiB are on
their way to one reader. A page that fell behind gets the whole again, not a gap.

Rust and the page both apply the changes, so they could differ. Six random plays are recorded with Rust's
result, and a test holds the page to it.

The task is in `src-tauri/crates/turn-engine/src/actor`, the page's side in
`src/features/acp-session/model/held/`.

## What it saved

Speed: not measured. A conversation used to keep three waiting threads; now it keeps none of its own.

## What we compared it with

The page itself. All 53 recordings (15 of the page's client, 38 of real programs) were played through its old
code. The new state differs in 16 places, each written down with its reason.

## What it can miss, and when to go back

- **It is off by default.**
- It outlives a reload, not its window: closing the window still ends the agent.
- It was tried with a real Codex, not with a signed-in Claude.
- The old path stays until slice S18 removes it.

Go back, by [the switch](one-path-replaces-another-behind-a-switch.md), if a conversation shows something else
after a reload than before it.

## Where the idea came from

One owner for each state, and a state built from its changes, are common practices. The design is in
[`turn-engine.md`](../../architecture/turn-engine.md), section 2.1.

## Commits or pull requests

#5223, #5252 (the threads), #5255 (`68a82f3572`: the 53 recordings and 16 places; `31cdfe815a`: the bound),
#5264. The page's side: `874cca77a5`, `eb93f2df58`, not on `main` when this was written. What was tried:
`docs/architecture/migration.md`, Revisions, 2026-12-25. Slice S16.
