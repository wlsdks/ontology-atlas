---
title: "A write of many relations lists the vault once"
doc_type: improvement
status: current
area: mcp
date: 2027-01-01
result: "twenty relations on 32,000 notes: from 2,155 ms to 384"
---

# A write of many relations lists the vault once

## The problem

An agent that builds a map writes up to fifty relations in one call. For each of them the server
listed the whole folder again and made its table of names anew, although a relation adds and renames
no note. A call that adds concepts tells how much of the code the map covers, before and after. For
that it read the text of every note twice, one note after another.

## What we did

The first relation that needs the list makes it, and the others use it
(`src-tauri/crates/mcp-server/src/tools/writes/add_relations.rs`). Each relation still reads its own
note from the disk, so an edit of another program between two of them is seen as before.

For concepts the second measure takes the texts of the first and opens only the notes that changed,
and the first reads on every core (`LoadedDocument::with_their_bodies` in
`src-tauri/crates/vault-document/src/loaded_document.rs`).

## What it saved

Milliseconds for one call, on a Mac with an Apple processor and 18 cores in use by other work
(2027-01-01). The server of 2.23.0 and the new one wrote to the same folder in turns. Medians of
five calls, and of three for 32,000 notes:

| Call | 2,000 notes | 8,000 | 32,000 |
|---|---|---|---|
| Twenty relations, before | 290 | 557 | 2,155 |
| Twenty relations, after | 182 | 215 | 384 |
| One concept, before | 182 | 558 | 2,280 |
| One concept, after | 143 | 395 | 1,546 |
| Twenty concepts, before | 413 | 1,058 | 4,056 |
| Twenty concepts, after | 428 | 878 | 3,158 |

One relation alone costs the same.

## What we compared it with

Keeping the texts of all notes between calls. It would spare the first reading too, but the server
keeps facts and not texts to stay small.

## What it can miss, and when to go back

A note that another program adds or removes while one call runs is not seen by the later relations
of that call. Before, they might have seen it. A list that could not be made refuses one relation,
and the next one tries again.

## Where the idea came from

Counting how often each call reads the folder.

## Commits or pull requests

Commit `e23061946d`.
