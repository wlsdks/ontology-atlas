---
title: "A program is stopped only while it is still the same program"
doc_type: improvement
status: current
area: desktop
date: 2026-12-22
result: "not measured; a program is no longer stopped by its number alone"
---

# A program is stopped only while it is still the same program

## The problem

Atlas stops agent programs: when a person presses Stop, when a fix ends, when the app quits. It named
each by its process number. The system gives a number to a new program once the old one is gone, so a
late stop could reach a stranger. Atlas also kept one number for each worktree. A second conversation
in the same worktree hid the first.

## What we did

A program is named by its number and the moment it started, together called its key. Before a stop,
Atlas reads the start again and refuses if it differs. A worktree now lists every conversation in it.

Later, everything that lists or stops a program moved to one crate,
`src-tauri/crates/machine-calls`. A stop by number alone does not compile there.

## What it saved

Not measured. No commit records a stop that reached the wrong program. The gap was found by reading the
code.

## What we compared it with

Moving the check into each place that stops something: the next place would forget it. Linux and
Windows can hold on to a program while its start is compared. macOS cannot, so a very short gap between
the comparison and the stop was accepted there.

## What it can miss, and when to go back

The first version had the fault it was meant to end. The review found two places that stopped a group
of programs after its leader had been collected, when the number could already belong to another. They
now look, stop, and collect last. A later slice found the same gap once more, in the code that handles
Atlas's own child programs.

A group is still stopped by number, right after the comparison. If a stop is ever refused for a program
that plainly still runs, look at how the start time is read.

## Where the idea came from

Our own reading of the code while the plan was written.

## Commits or pull requests

Pull request #4888 (`2a6afcd3ef`, `4f1e223755`) and #5029 (`a757382e0e`, `73be642cd1`). Slices S03 and
S05b.
