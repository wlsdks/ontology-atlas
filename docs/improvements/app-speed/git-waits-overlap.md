---
title: "The Git page waits for two things at once"
doc_type: improvement
status: current
area: desktop
date: 2026-12-29
result: "a commit is on the screen after 611 ms, before 852 ms; a switch after 730 ms, before 798 ms"
---

# The Git page waits for two things at once

## The problem

After a press the Git page did one thing after another, though neither needed the other's answer. A
commit that takes over 200 ms shows "Committing", and those words stay 400 ms so that they can be read.
Only then were the files read again. A switch read the changed files, and then asked Rust whether the
switch can be made. The plain list of commits, shown where the branch tree cannot be read, waited for
the changed files only to learn which commit is checked out. The recorded times of the calls show this.

## What we did

The files are read as soon as Git has committed, and shown with the answer once the words have stood. A
switch looks at both at once where the last count found no changed file; the press still waits for the
files, and Rust checks again as it is made. The plain list takes the commit from the names of the
repository. The code is in `src/widgets/git-repository/model/commit-press.ts` and `use-branch-acts.ts`.

## What it saved

From the press to the new state on the screen, on 2026-12-29 in the desktop app on a Mac, with a copy of
this repository of 18,006 files. Each figure is the middle one of 12 runs, the slowest in brackets.

| | Before | After |
|---|---|---|
| Commit | 852 ms (857) | 611 ms (612) |
| Commit with a hook of 250 ms | 855 ms (1,061) | 727 ms (1,106) |
| Switch with nothing uncommitted | 798 ms (902) | 730 ms (846) |
| First row of the branch tree | 189 ms (202) | 185 ms (205) |

The branch tree never waited for the files. The plain list was measured in a browser with recorded delays
only: 544 ms before, 357 ms after.

## What we compared it with

Showing the answer before the files are read would be faster, and would stand beside a list that is older
than the commit. Shorter words would be faster too, and might not be read.

## What it can miss, and when to go back

A commit that shows its words cannot settle before 600 ms. A look at a switch is made for nothing where a
file changed since the last count. If a commit is ever said beside its own files, look here first.

## Where the idea came from

Pull on the same page already read the repository while its words stood.

## Commits or pull requests

`bdbadd2c39`, whose body says why, and the commit that adds this file.
