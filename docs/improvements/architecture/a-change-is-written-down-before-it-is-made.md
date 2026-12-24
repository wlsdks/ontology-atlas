---
title: "One door is built for a change with no way back, and it writes the change down first"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; three changes go through the door"
---

# One door is built for a change with no way back, and it writes the change down first

## The problem

Some things Atlas does cannot be taken back by a second press: it deletes a file or stops a program. Each
such feature brought its own second look, its own log and its own answer to a repeated press. After a
crash nobody could say whether the last change was made.

## What we did

One door now stands for all of them (`src-tauri/crates/act-door/src/door.rs`). The app holds
it, the page asks at it, and a quit waits for a change in hand. Cleanup,
[the deletion of a fix's worktree](deleting-a-fix-says-what-is-lost.md) and the stop of a server go through it.

The person is shown what will change. After the press the door does four things for each target. It writes
a line to the disk. It looks at the target again. It makes the change only if the target is still what
the person saw. It writes how that ended. A second press gets the first one's answer. A press on a
place that is in use waits its turn.

## What it saved

Not measured. The line costs 3 ms at the median and 7 ms at the worst, on one Mac.

## What we compared it with

The plan's own order: look first, then write the line. A target that changed during those milliseconds
was changed all the same. A test that plants this fails with the old order.

The plan also sent every change through the door, until [a count](only-a-change-with-no-way-back-needs-the-door.md).

## What it can miss, and when to go back

These were wrong at first, and are repaired:

- Two presses could change one file at once, because one place can have several paths.
- A target that was refused said "try the same press again". That can never work.
- The log promised to hold no path, and nothing checked it. A path is now cut to its last part.
- A shortcut on the page asked and pressed at once, which hid what would change.

After a crash, a line without an ending means only that Atlas does not know how it ended. The next start now
shows each such line in Needs you: which change, on what, when, and where to look.

The stop of a server says more exactly what became of it: it still listens, it closed its port and runs on,
or another program has the port.

Cleanup was the first real use. The design held, and [the review of it](../reliability/a-cleanup-keeps-work-it-cannot-see.md)
gave three rules for the next: look only at the one thing asked for; after a failed step of Git, read again
what is left; let go of an earlier Undo only once something has changed.

## Where the idea came from

Writing down an intention before acting on it is a common practice in databases.

## Commits or pull requests

`0e44799aa6`, `7d0047a198`, `d4364ccc46`, `eb645fb220`, `bb0eb55144`, `f0be5a768f`, and for part B `54c38d9768`,
`e40c71d43b`, `33b00ab329`, `6e7ad103e0`; for Cleanup `1411d585ee`, `f3a444dec5`; the last
parts `d84a6c84aa`, `0da8f48ac4`; the server `6a934f5532`. Part A is on `main` with
pull request #5136; the rest was not when this was written. Figures:
`docs/architecture/acts.md`, section 4. Slice S10, all parts.
