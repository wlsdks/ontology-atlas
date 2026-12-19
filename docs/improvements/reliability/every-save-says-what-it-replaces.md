---
title: "Every save says what it replaces, and the program refuses one that does not"
doc_type: improvement
status: current
area: desktop
date: 2026-12-19
result: "fifteen ways to lose text closed; a new save that says nothing no longer compiles"
---

# Every save says what it replaces, and the program refuses one that does not

## The problem

A note can change between the moment Atlas reads it and the moment Atlas saves it: an agent, an
editor or a sync service writes too. A count of two months found 28 fixes for saves that erased such
words, each made for its own case. The writer still took a save that did not say what it was made
from, and then it compared nothing.

## What we did

Every save now carries one of four statements: over this text, over this time (for bytes that are no
text), a new file, or a named reason to write unread. There is no default, in Rust or in the page.
The writer compares right before it replaces the file. The page has one door,
`src/shared/lib/vault-folder/checked-save.ts`; `src-tauri/src/vault/save_over.rs` holds the
statements.

Three tests make every kind of edit on generated notes while another program writes the same files
at each possible moment.

## What it saved

Fifteen ways to lose text, listed in the commits. The three tests take 10 s together on an M-series
Mac (one run each, 2026-12-19). They fail when the older faults are put back.

## What we compared it with

A check in each caller, the state before: the next caller forgets. The file's time alone: two saves
can carry the same time.

## What it can miss, and when to go back

Discarding or restoring a document on the Git page is not covered yet: Git replaces the file, also
when it changed after the person read what would go. Another program can still write in the
microseconds between the comparison and the replacement. A save that asks for the wrong new value is
not seen.

## Where the idea came from

Our own list of the 28 fixes. [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110#name-if-match) has
the same rule for the web.

## Commits or pull requests

`b007f4d690`, `529e20f5`, `77dfbe58fa`, `2e06bb6a` and `ee12ecdf39` are older faults. The change
itself is the branch `fix/checked-saves`.
