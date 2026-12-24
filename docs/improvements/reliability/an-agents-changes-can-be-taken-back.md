---
title: "What an agent changed can be taken back, also without Git"
doc_type: improvement
status: current
area: agents
date: 2026-11-29
result: "20,000 notes: 669 ms for the first copy, 56 ms for each later one"
---

# What an agent changed can be taken back, also without Git

## The problem

Agents may write notes without asking each time. A person then needs a way back, in any folder, also
without Git. Git itself does not fit: it would save the person's own unfinished edits too and run
their scripts.

## What we did

When an agent's turn starts, the app copies the notes into its own data folder, each version once
under its hash. What the agent writes together is one group. Undoing takes back a whole group or
nothing, and refuses when the person has changed one of its files since. The crate is
`src-tauri/crates/agent-undo`.

## What it saved

20,000 notes, 31.5 MB (2026-11-29, Mac with Apple processor): 669 ms for the first copy, 56 ms
later, because only changed files are read.

## What we compared it with

Git, refused for the reasons above. One file for each copy took 4.3 s, so many copies share a file.

## What it can miss, and when to go back

Writes outside the folder are not covered. A review on the same day found that a person's save
during a turn could have been taken back too; such saves are now noted and left out. Until
2026-12-24 that held only for saves made in Atlas: another editor's words went with the undo. Now
the page tells the store when a tool that may write began, the disk's own time of change tells an
earlier save from the agent's, and the folder is read once more before a write is allowed. A save
made while a long command runs still cannot be told apart; the list says so before the press.
Copies are kept
for 14 days within 1 GiB, and the newest always.

## Where the idea came from

Storing content under its hash is how Git works inside.

## Commits or pull requests

Commits `45954836f3`, `0c12d1f12c`, `59a1052391` and `7a673dcba4`.
