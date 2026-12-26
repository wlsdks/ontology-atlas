---
title: "What an agent sends has types in Rust, held to what the page makes of it"
doc_type: improvement
status: historical
area: agents
date: 2026-12-24
result: "not measured; the published library refused 11 of 114 recorded messages, our types read them all"
---

# What an agent sends has types in Rust, held to what the page makes of it

**No longer in use.** On 2026-12-26 Atlas dropped the agent protocol this was built on, before the new path was on for
anyone, and deleted it ([migration.md](../../architecture/migration.md), S16).

## The problem

The conversation with an agent runs on the page, and a reload ends it. It is to move to Rust. The first
step is to read there every line that the page reads today, and to mean the same by it. A line read
differently could allow something the page would have asked about.

## What we did

Fifteen recordings hold what the page and an agent say to each other, and what the page made of each line.
The Rust types must read the same (`src-tauri/crates/turn-engine`). An agent's line is never refused for a
part nobody knows; a line of our own with such a part is an error.

## What it saved

Nothing when this was written: no part of the app used the types. Since 2026-12-25
[a conversation the app holds](a-conversation-with-an-agent-can-live-in-the-app.md) reads with them. They moved to
the crate `agent-protocol`, and that conversation is off by default.

## What we compared it with

The published Rust library of the protocol, which would have spared us the work. It refused 11 of the 114
messages: ten that the page reads, most of them odd on purpose, and one the page sends. It would also
change the order of members in every file of that kind the app writes. It built in 7.5 s from nothing, our
crate in 1.0 s.

## What it can miss, and when to go back

The recordings were not as complete as we thought. A review, before anything used the types, found that
they left out the names on which an automatic Allow rests. It also found that a part sent twice erased all
around it, and a second look that one unreadable number could hide the server a request came from. A
judge would then have allowed what the page asks about.

Those recordings are scripts and made-up transcripts. Since then [22 prompts to a real agent](../ways-of-working/a-real-agent-shows-what-a-stand-in-hides.md)
gave 21 real ones, and four kinds of line that the types did not know and now read. If the types cannot match a
later recording, look at the library again.

## Where the idea came from

Recording what the old code does before replacing it is a common practice.

## Commits or pull requests

`8bf1678ddd`, `41ddb22015`, `6d257a2021`, `f2effefd09`, on a branch for the next pull request when this was written. Figures: `docs/architecture/turn-engine.md`,
section 4. Slice S14.
