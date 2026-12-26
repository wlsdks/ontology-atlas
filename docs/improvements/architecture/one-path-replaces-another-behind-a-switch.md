---
title: "A new path stands beside the old one until a switch moves each agent over"
doc_type: improvement
status: historical
area: architecture
date: 2026-12-25
result: "not measured; the new path can be turned on and back for one agent program at a time, and is off for all"
---

# A new path stands beside the old one until a switch moves each agent over

**No longer in use.** On 2026-12-26 Atlas dropped the agent protocol this was built on, before the new path was on for
anyone, and deleted it ([migration.md](../../architecture/migration.md), S16).

## The problem

Replacing the page's way to hold a conversation in one step would leave no quick way back.

## What we did

Both ways stand side by side. A file in the app's data folder, `switches.json`, can move one agent program to
[the new one](a-conversation-with-an-agent-can-live-in-the-app.md), or back. A missing or damaged file moves
nothing. Each switch must name the slice that removes it, here S18.

It covers the map's chat alone. A conversation of a fix, or of a screen with its own rules about writes, stays
with the page.

The chat panel can take either. The new side is in `src/features/acp-session/model/held/`: 16 modules, 1,648
lines without tests, the largest 476.

## What it saved

Not measured. For now there is more code.

## What we compared it with

The old way, in a review of the page's side. Since then:

- Stopping the agent stops its turn first.
- A stop pressed before the turn has a name is sent once it has one.
- An answer that did not arrive is said on its card, which takes another press.
- After a reload the page takes back its conversation, with the open card.
- A program whose start failed is ended.
- A conversation whose task failed is let go. Before, its agent ran on and nobody could ask it anything.

## What it can miss, and when to go back

- **The switch is off for every program.** A trial with a signed-in Claude and a second independent review,
  of the repairs above, are still owed.
- On the new path, turning "Ask before every write" off counts from the next turn, not at once.
- S18 removes the old way after two releases with the switch on by default and no way back used.

To go back, set the program to `false` in the file and load the page again.

## Where the idea came from

Running two ways behind a switch is a common practice.

## Commits or pull requests

`874cca77a5`, `c5a81b2ec4` (smaller modules), `36804720b1` (a failed task), `eb93f2df58` (the review); lines
counted at `82c7730123`. None was on `main` when this was written. The plan: `migration.md`, S18.
