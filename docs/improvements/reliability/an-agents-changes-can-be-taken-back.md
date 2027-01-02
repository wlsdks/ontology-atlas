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
under its hash. A file of another kind, such as a table, is copied by itself as a file tool of the
agent is about to write it (since 2026-12-27; until then its change was not even listed). What the
agent writes together is one group. Undoing takes back a whole group or
nothing, and refuses when the person has changed one of its files since. The crate is
`src-tauri/crates/agent-undo`.

## What it saved

20,000 notes, 31.5 MB (2026-11-29, Mac with Apple processor): 669 ms for the first copy, 56 ms
later, because only changed files are read.

The write of another file waits for its copy (2026-12-27, the same kind of Mac, median of 15): 10 ms
for 1 MB and 16 ms for 8 MiB, the most that is copied of one file.

## What we compared it with

Git, refused for the reasons above. One file for each copy took 4.3 s, so many copies share a file.

## What it can miss, and when to go back

Writes outside the folder are not covered. A file that is no note and that a command alone
changes is not seen. One over 8 MiB, past 64 MiB in a turn, hidden or with secrets is named only. A review on the same day found that a person's save
during a turn could have been taken back too; such saves are now noted and left out. Until
2026-12-24 that held only for saves made in Atlas: another editor's words went with the undo. Now
the page tells the store when a tool that may write began, the disk's own time of change tells an
earlier save from the agent's, and the folder is read once more before a write is allowed. A save
made while a long command runs still cannot be told apart; the list says so before the press.
Copies are kept
for 14 days within 1 GiB, and the newest always.

In a repository a Mac tells many of these saves apart since 2027-01-02: it marks each file for the program
that wrote it last. In 300 random rounds of a person, two agents and an editor that saved after
a command had written and before it ended, 26 lost words before and 1 after; that one has another cause.
It costs the undo of what a command writes through a container, whose files have another mark too. It helps only where the editor's mark differs from that of Atlas, as
Visual Studio Code's does on the Mac we measured, and Orca's does not. Apple does not document the mark, so
where it is missing the undo works as it did.

The copies of changes in a repository (`src-tauri/crates/agent-steps`) are swept as they take too much
room. Until 2027-01-01 a sweep took those no step named yet, also of a call that still ran, so the undo of
that call then said that it had no copy. Now the copies an open call may need stay until it has ended.

## Where the idea came from

Storing content under its hash is how Git works inside.

## Commits or pull requests

Commits `45954836f3`, `0c12d1f12c`, `59a1052391` and `7a673dcba4`.
