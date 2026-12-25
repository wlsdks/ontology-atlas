---
title: "The MCP program's answers are compared in a third of the time"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "one comparison of 371 cases takes 28 s in place of 70, and leaves no files where it left 113,000"
---

# The MCP program's answers are compared in a third of the time

## The problem

Every change to a crate of the MCP program sends it 371 recorded cases and compares each answer, each
written file and each time. On a busy Mac that took 70 to 105 s, the longest check of a local run. Only 22 s
of processor time was the work itself; the system spent 78 s on files:

- each case got its folder by copying it file by file, and the last one was deleted before it;
- one case asks about a note that 50,000 others depend on. All were written anew in every run;
- the time of every file was read again after every answer, though most tools only read.

Nor did a run delete its folder at the end. Some 65 of them lay in the computer's temporary folder.
Removing 51 took the disk from 12.6 to 10.0 million files, so about 50,000 each and a quarter of all files
together. A run measured alone left 113,000. No check looked there, and the job that
clears the folder every three hours waits a day.

## What we did

- On a Mac a folder is copied in one system call, which keeps the times too. Elsewhere as before.
- The last case's folder is moved aside and deleted while the next case runs.
- The wide case has 5,000 notes. It is there to show a list that forgets its limit, and one that
  writes 5,000 lines in place of five is as plain as one that writes 50,000.
- The times are read again only after a tool that may write, or in a case that changes files itself.
- Eight cases run at once where there are eight cores.
- The run's folder goes when the run ends.

## What it saved

Measured on 25 December 2026 on one Mac with other sessions at work (load 18 to 36):

| | Before | After |
|---|---|---|
| Time on the clock | 70 s | 28 s |
| Processor time | 100 s | 72 s |
| Files left behind by a run | 113,000 | 0 |
| The wide case's recorded answer in Git | 2.2 MB | 0.2 MB |

Eight at once alone gained nothing before (86 s), because one process waited for the files.

## What we compared it with

The wide case's old and new answers: the same 8,891 pieces, apart from counts, times, hashes and which
notes are named. The harness's own 55 tests, which plant faults, pass.

## What it can miss, and when to go back

A list that keeps to its limit up to 5,000 and not beyond. A tool that says it only reads and writes a
time an answer shows, then writes again before the case ends; the changed file itself is still found.

## Where the idea came from

A profile of one run. The one-call copy was already used for
[a new worktree's libraries](a-new-worktree-starts-with-built-libraries.md).

## Commits or pull requests

The commit `perf(mcp): compare the program's answers in a third of the time`.
