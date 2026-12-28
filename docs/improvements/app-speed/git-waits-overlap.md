---
title: "The Git page waits for two things at once"
doc_type: improvement
status: current
area: desktop
date: 2026-12-29
result: "a commit is on the screen after 480 ms, before 852 ms; a switch after 596 ms, before 798 ms"
---

# The Git page waits for two things at once

## The problem

After a press the Git page did one thing after another, though neither needed the other's answer. A
commit that took over 200 ms showed "Committing", and those words stay 400 ms so that they can be read.
A plain commit takes about 250 ms, so its words came as it ended. Only after them were the files read. A switch read the changed files, and then asked Rust whether the
switch can be made. The plain list of commits, shown where the branch tree cannot be read, waited for
the changed files only to learn which commit is checked out. The recorded times of the calls show this.

## What we did

The files are read as soon as Git has committed, and shown with the answer once the words have stood.
The words now come after 300 ms, so a plain commit shows none. The press looks taken from the first
frame, 15 ms after it, and takes no second one. Finish merge and Push keep their 200 ms: a merge first
reads the repository, and a push waits for the network, so later words would gain them nothing. A
switch looks at both at once where the last count found no changed file; the press still waits for the
files, and Rust checks again as it is made. The plain list takes the commit from the names of the
repository. The code is in `src/widgets/git-repository/model/commit-press.ts` and `use-branch-acts.ts`.

## What it saved

From the press to the new state on the screen, on 2026-12-29 in the desktop app on a Mac, with a copy of
this repository of 18,006 files. Each figure is the middle one of 12 runs, the slowest in brackets.

| | Before | After |
|---|---|---|
| Commit | 852 ms (857) | 480 ms (497) |
| Commit with a hook of 250 ms | 855 ms (1,061) | 768 ms (1,081) |
| Switch with nothing uncommitted | 798 ms (902) | 596 ms (831) |
| First row of the branch tree | 189 ms (202) | 185 ms (205) |

After is with the switch that [asks Git side by side](a-switch-asks-git-side-by-side.md). Its figure is
the middle of three rounds: 578, 596 and 626 ms. The page's part alone gave 725, 734 and 782 ms. A
commit took 455 ms before that step came in and 480 ms after; nothing in it belongs to a commit, so we
take the difference for the load of the computer.

A switch comes in two speeds, with the old code and the new. The look at the files takes about 100 ms or
about 185 ms, for several switches in a row. We did not find out why. The index that Atlas keeps may be
the reason, because it does not keep what was read in the second of a change.

The branch tree never waited for the files. The plain list was measured in a browser with recorded delays
only: 544 ms before, 357 ms after.

## What we compared it with

Showing the answer before the files are read would be faster, and would stand beside a list that is older
than the commit. Shorter words would be faster too, and might not be read.

## What it can miss, and when to go back

A commit that takes over 300 ms shows its words and cannot settle before 700 ms, 100 ms later than with
words after 200. A look at a switch is made for nothing where a
file changed since the last count. If a commit is ever said beside its own files, look here first.

## Where the idea came from

Pull on the same page already read the repository while its words stood.

## Commits or pull requests

`bdbadd2c39` and `8ad578db0f`, whose bodies say why.
