---
title: "A year of commits compares only what counts"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "My constellation: 1,879 to 322 ms, with a quarter of the processor time"
---

# A year of commits compares only what counts

## The problem

My constellation counts a year of commits: whose they are, which parts of the code they touched and how
many concepts stood each week. One run of Git printed the names of all files that every commit changed,
42 MB for 27,553 commits. Comparing the trees of a commit is nearly all that costs, and most names were
thrown away.

## What we did

First Git is asked for the facts of every commit without file names. Then names are asked only where they
count: for the person's own commits with an agent, and, on the line of the main branch, for files that
were added or removed in the map and in the agents' folders. The names are asked 2,000 commits at a time,
six runs at once (`src-tauri/crates/agent-harness/src/work_year/history.rs`).

## What it saved

A copy of this repository with 27,553 commits, on the owner's Mac while other work ran. The old and the
new program ran one after the other over the same files, and their full answers were compared.

| | Before, two runs | After, two runs |
|---|---|---|
| First read | 1,879 and 1,911 ms | 322 and 313 ms |
| Processor time of two reads | 4.1 and 4.2 s | 1.1 and 1.0 s |
| Memory of Atlas itself at its peak | 7 MB | 8 MB |

The answers were the same to the byte.

## What we compared it with

The one run cut into parts, all names kept: 541 ms, but more processor time than before and 60 MB of
memory. Keeping the answer for a second visit: a commit undoes it, and the read is short now.

## What it can miss, and when to go back

A person whose commits are nearly all in the year gains less, because each of them needs its names.

## Where the idea came from

A measurement of Git with and without file names: 0.19 s against 1.68 s.

## Commits or pull requests

The commit that adds this file.
