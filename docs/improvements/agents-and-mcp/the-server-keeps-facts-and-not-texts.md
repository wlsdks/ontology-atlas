---
title: "The agents' server keeps what it needs from a note, not the text"
doc_type: improvement
status: current
area: mcp
date: 2026-11-19
result: "50,000 notes: a target of 175 MB where 336 to 381 MB were held"
---

# The agents' server keeps what it needs from a note, not the text

## The problem

The server held the text of every note for the whole session: 181 MB for 50,000 notes, and 336 to
381 MB in total. Only one kind of question reads the texts, and only two kinds of change rewrite
them.

## What we did

It keeps each note's header fields and a few facts from the text: where it starts, what it links to,
and a short fingerprint that tells which words cannot be in it. A question about words then opens
only the notes that might contain them. A text read back must have the same hash as before, or the
question fails and says so. The same shape is used in the Rust server, in
`src-tauri/crates/vault-document`.

## What it saved

The limit in the check after 20 questions became 175 MB, which is the most we measured plus about 15
% (2026-11-19, JavaScript server).

## What we compared it with

A faster hash in JavaScript. The engine's own SHA-1 was faster than the 64-bit ones we measured: 54
to 78 ms for all notes.

## What it can miss, and when to go back

The fingerprint can say "maybe" for a text that does not contain the words. That costs one read and
never a wrong answer.

## Where the idea came from

A fingerprint of this kind is a Bloom filter, a method of 1970.

## Commits or pull requests

Commit `293f5d55ab`.
