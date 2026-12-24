---
title: "A new worktree no longer floods the Mac's file notices"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "a new worktree makes 156 to 211 thousand file changes, from 1,155 to 1,431 thousand; why the service grew to 47 GB is not known"
---

# A new worktree no longer floods the Mac's file notices

## The problem

macOS has a service, `fseventsd`, that tells programs which files changed. Editors, tools that build on
each save, and Atlas's own watch rely on it.

On 2026-12-24, after 13 days without a restart of the Mac, this service held 47 GB of memory and kept one
processor core busy. The system's own reports gave 20 MB on 19 December and 40 to 48 MB on 22 December,
so it grew within two days. It told changes late or never: 10 s after we made 20,000 files, it had
counted fewer than 10,000. Tests that wait for a file change failed, though the code was right. The
3,403 tests of the app took 321 s that day, and 136 s after the service was started anew (one run each).

**What made it grow is not known.** Shown is only that the changes come on the days we work. By the
service's own numbers, a day without work has 0.03 to 0.3 million changes in six hours, and a working day
100 to 235 million. In 44 hours there were 908 million, and 10.4 million in the worst two minutes.

## What we did

**The service.** A person ran `sudo killall fseventsd`. macOS started it again by itself, with 3 MB.

**The largest flood we could end.** A Git hook gives each new worktree the outside libraries that
[another one compiled](a-new-worktree-starts-with-built-libraries.md). It copied them file by file, and
each file made 10 to 20 changes. It now asks macOS to clone each library's folder in one call
(`clonefileat`, in `scripts/worktrees/seed-rust-crates.mjs`). If the call is refused, the old copy still
does the work.

**A warning.** When an agent's session starts and the service holds over 500 MB, one line says so, says
what to do, and asks to note what ran (`scripts/worktrees/file-notice-service.mjs`).

## What it saved

Measured by hand on 2026-12-24 on one Mac, after the restart. A count is the service's last number after a
command less the one before, so it holds whatever else the Mac did.

| | Before | After |
|---|---|---|
| The copy alone: 445 libraries, 35,759 entries | 518 thousand changes, 3.9 s | 4 thousand, 0.4 s |
| A whole new worktree, three runs each, partly alternated | 1,155, 1,431 and 1,296 thousand | 156, 211 and 166 thousand |
| The same runs, time | 10.7, 12.4 and 13.5 s | 4.4, 7.1 and 6.2 s |

The clone has the same names, sizes, modes and file times, and the same ten crates compile afterwards.
Removing a worktree costs what it did.

What else makes changes, in thousands, one reading each unless a range is given:

| Command | Changes |
|---|---|
| `git status`; the type check | 0 |
| A sixth of the contract tests | 3 |
| Clippy | 9 |
| A quarter of the unit tests | 80 |
| The app built again after one changed line | 116 |
| A new worktree without our hook | 143 |
| A worktree removed | 270 to 370 |
| Packages installed | 305 |
| All tests of the scripts | 677 |
| Our hook alone, before | 1,041 |
| One worktree's folder of partial builds copied, 124,303 entries | 1,058 |
| The app's tests, which make real Git repositories | about 3,300 |

## What we compared it with

Leaving the copy out: each worktree would compile the libraries again.

We also tried to make the healthy service grow, to find the cause. None of these did it; it held 12 MB at
most in the trial with subscriptions:

- a program that asks for changes and is then paused, with 2.5 million changes;
- 1, 4 and 10 programs that change files at once;
- 1,500 subscriptions opened and closed, 300 of programs that were killed, and 400 open at once;
- 1.8 million files deleted;
- asking for past changes. This hardly tested anything: of the last 30 million it gave 42.

Two stronger ways to make fewer changes, tried and not taken yet:

- A whole worktree cloned folder by folder from a clean one: about 11 thousand changes in place of 144
  thousand without our hook, but 3.6 s in place of 1.4 s, because Git reads every file again.
- Builds on a disk image of their own, thrown away whole: no change for what 545 thousand deleted one by
  one, but writing there makes as many as before, and letting go of the image took 11 s.

We also ran the app's tests with Git's sample files turned off and saw no fewer changes. That trial showed
nothing: the tests clear Git's settings before they start, so the files were never off. The tests have
since been changed, and [make about half as many](the-app-s-tests-make-half-the-file-changes.md).

## What it can miss, and when to go back

**Our first figures were wrong.** Before the restart we counted the changes of each command and called
worktrees and installs cheap. The broken service gave its numbers late. A new worktree read 25 thousand
then and 1,159 thousand after, 46 times as much. Test the measuring tool on a known amount first: make
20,000 files and see whether it counts them.

**A cloned folder gets a new time.** The command that clears old builds went by that time and would have
kept every old one for ever. A test caught it. The age now comes from the notes inside the folder.

The manual of macOS advises against cloning whole folder trees this way. We clone one library at a time. If
a library is ever incomplete after a clone, go back to the file by file copy.

One reading of 922 thousand for removing a worktree did not come again, and we cannot explain it.

We ended one flood, not all, and do not claim that floods alone make the service grow. Look again the first
time the warning appears, and write down what ran since the service was small.

## Where the idea came from

A test run that failed for no fault of the code, and our own counting.

## Commits or pull requests

`aa3e632402`, not on `main` when this was written. It holds the 47 GB and the size of the gain. The other
figures were read by hand that day and no log of them is in the repository.
