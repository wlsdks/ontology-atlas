---
title: "What tickets changed is read from Git once"
doc_type: improvement
status: current
area: agents
date: 2026-12-31
result: "30,000 tickets and their changed files: 6.0 s the first time, 0.17 s after that. Not pairing moved files took the first read from 24 s to 6 s"
---

# What tickets changed is read from Git once

## The problem

A page about where work leaves its scope needs the files each ticket changed. An opened ticket asks Git for
its own. For tens of thousands of tickets that would be tens of thousands of runs of Git at every opening.

## What we did

The crate `ticket-ties` keeps, in one file for each repository in the app's cache folder, where each ticket was
meant to work and what it changed. A look lists the tickets, and reads only those whose file has another time
or size. All new pairs of commits go to one `git diff-tree --stdin`, 4,096 at a time
(`src-tauri/crates/ticket-ties/src/changes.rs`). The file is never the truth: cut or lost, it is made again.
The questions behind the relations tab of Tickets read it, in the background.

## What it saved

An Apple silicon Mac in use by other work, 2026-12-31, release build. The tickets were made up, each with two
commits of this repository and some 5 KB of words. First: the middle of 3 runs. The others: the median of 21.

| Tickets | First | Nothing moved | One ticket moved | Kept file |
|---|---|---|---|---|
| 1,000 | 0.31 s | 0.014 s | 0.025 s | 2.0 MB |
| 30,000 | 6.0 s | 0.17 s | 0.27 s | 21.4 MB |

The question behind the relations tab, which places every file on the map and counts, took this long with the file
kept, the same day, at a load of 4 to 15 (three runs, each the median of 21):

| Tickets | Concepts on the map | First version | Now |
|---|---|---|---|
| 1,000 | 99 | 0.06 s | 0.06 s |
| 30,000 | 99 | 0.44 s | 0.35 to 0.39 s |
| 30,000 | 2,000 | 0.62 to 0.68 s | 0.36 to 0.39 s |

Since then each answer also asks Git for the names of the files there are now, so that a file that moved is not
called outside. The clone it was measured on had no list of files before, and has one of some 19,700 here. Two
alternating runs the same day, load 4 to 9, medians of 21:

| Tickets | Concepts on the map | Without the names | With them |
|---|---|---|---|
| 1,000 | 99 | 0.068 to 0.071 s | 0.078 s |
| 30,000 | 99 | 0.434 s | 0.444 to 0.446 s |
| 30,000 | 2,000 | 0.441 to 0.443 s | 0.444 to 0.445 s |

A file is judged by what its concept had when the ticket began, which the map's own history in Git tells. That has a
cost at every question. Against an earlier draft of this feature, which asked for neither the names nor the history,
two alternating runs, load 4 to 11, medians of 21:

| Tickets | Concepts on the map | An earlier draft | The exact rule |
|---|---|---|---|
| 1,000 | 99 | 0.069 s | 0.090 s |
| 30,000 | 99 | 0.434 to 0.435 s | 0.478 to 0.480 s |
| 30,000 | 2,000, in no repository | 0.440 to 0.441 s | 0.475 to 0.478 s |

An opened ticket that settles a line asks the same: 0.097 to 0.098 s at 1,000 tickets, 0.50 to 0.51 s at 30,000.

The history of 90 days is read once and again after a commit; an edit of the map reads only what is not committed.
Three runs each; the peak is that of the app's test process, without Git's own:

| Map | Git printed | First reading | After an edit | Peak with it | Without it |
|---|---|---|---|---|---|
| 99 notes, this repository | 1.2 MB | 0.06 s | 0.014 s | 46 to 47 MB | 26 MB |
| 2,000 notes, made, 1,000 changed in each of 40 commits | 48.7 MB | 3.1 s, 6.7 s the first time | 0.048 s | 116 to 117 MB | 38 MB |

Above 128 MB of printed changes the history counts as not known.

Two things took the time: each file was held against every concept a scope names, and the pairs of places were
counted in hash maps. Now a file finds its concepts by the notes that cite it
(`src-tauri/crates/folder-answers/src/evidence/file_concepts/places.rs`), and the figures of one place after the
other stand in one row.

## What we compared it with

The first version had Git pair each moved file with its old name (`-M`). 30,000 tickets then took 24 s, and Git
alone 22 s in place of 3 s. Without pairing, Git tells of the old name as gone and of the new one as come. Over
the 30,000 pairs, with 63,544 moved files, both ways named the same files.

## What it can miss, and when to go back

A ticket written again in the same tick of the file system's clock and to the same length looks unchanged. Windows
gives writes within about 16 ms the same time, and a test failed there once for it. So a ticket written within 50 ms
of a look is read again at the next one (2027-01-02); a file system with a coarser clock can still hide a write. A
ticket that Git lacks the commits of is asked for again at each look, since a fetch may bring them. In a
repository with lost folder lists Git has a commit and cannot compare it. A look ends after five such pairs and the
next goes on behind them: with 200 of them a look took 0.17 s, and 2 s when it went through all. A ticket without a
written `base` has no files here: Atlas writes that commit when it lists the tickets. If a
page needs to know which old name became which new one, pairing has to come back, for the files of that page
alone. Two names that are not UTF-8 and differ only there count as one file.

## Where the idea came from

The plan for the relations tab of Tickets asked for one run of Git. Leaving out the pairing came from timing
each part of the first version.

## Commits or pull requests

The pull request that adds `ticket-ties`. The measure is `tests/ties/measure.rs` in that crate.
