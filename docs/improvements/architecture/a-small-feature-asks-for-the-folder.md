---
title: "A small feature reads the folder a person opened, and only when it asks"
doc_type: improvement
status: current
area: architecture
date: 2026-12-25
result: "a read without permission passed every check, now refused; a feature that reads the folder edits 3 shared files"
---

# A small feature reads the folder a person opened, and only when it asks

## The problem

A small feature stands in one folder and one line of a list, so it can leave whole. A list says what of the
app it may use, and the open folder was not on it. A feature that asked for permission to read was refused.
A planted one that read a path from the page, and asked nobody, passed every check. No shipped feature did.

Most work needs the folder. Of the 56 feature commits after this frame was ready, none used it.

## What we did

- A feature may take the open folder as a value it cannot make by itself. Atlas checks the permission when
  it is opened, and hands out names below it, never a path (`src-tauri/crates/granted-vault/src/asked_vault/files.rs`).
- A hidden file, or one named like a password file, is not there for a feature.
- A feature that reaches a disk by itself is refused by the build's rules, unless it is named with its
  reason (`source-rules/tests/structure_rules/feature_folders.rs`).

## What it saved

A trial feature that counts unticked boxes edited three shared files, five lines in all, and left with three
deletions. Before, it could not be written within the rules.

## What we compared it with

- Letting a feature use all that the app knows of folders: one line, but it could then write unseen.
- A place on the screen Needs you too: built, 21 files, and not kept, since no feature asks for it.

## What it can miss, and when to go back

The rule reads words, so a read through another library's own name escapes it. Files made while a
feature reads are not seen until it asks again. If the next features still go round the frame, look again.

## Where the idea came from

Our own trial: [the change trial, repeated](../../experiments/2026-12-25-architecture-change-trial-repeated.md).

## Commits or pull requests

`5beec7b9f4`, `1b491467d5`, `d9ada31a61`, `e7673f8006`.
