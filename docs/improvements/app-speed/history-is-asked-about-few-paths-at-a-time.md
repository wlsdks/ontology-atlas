---
title: "History is asked about a few paths at a time"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "Dates of a map and its cited files: 2,249 to 551 ms on the first read, and old files get a date they lacked"
---

# History is asked about a few paths at a time

## The problem

When a folder opens, the app asks Git when each note and each cited file last changed. It asked about up to
512 paths in one run. Git compares every entry of each folder it opens with every path it was given, so
444 paths cost 3.9 s of processor time, while the same 3,000 commits without a path cost 0.2 s. The run
also stopped after 3,000 commits that touched any of its paths. Busy files used those up, and 20 of the
444 paths, all files that had not changed for long, got no date.

## What we did

The paths are sorted, so that neighbours stand together, and asked 32 at a time with six runs at once
(`date_paths` in `src-tauri/crates/source-scan/src/path_dating.rs`). Each run has its own 3,000 commits.
The app and the MCP server call the same function, so both give the same dates.

## What it saved

A copy of this repository with 27,553 commits, on the owner's Mac while other work ran. The old and the
new program ran one after the other over the same files, and their full answers were compared.

| | Before | After |
|---|---|---|
| First read of the states of all evidence, one run each | 2,249 ms | 551 ms |
| 444 paths asked of Git alone, clock | 4.18 s | 0.56 s |
| 444 paths asked of Git alone, processor | 3.88 s | 2.52 s |

Of 127 paths compared with `git log -1` for that path alone, 24 differed before and 4 differ now. The
answer about the evidence of this map was the same both ways.

## What we compared it with

Groups of 128, 64 and 16: 1.19, 0.78 and 0.53 s on the clock; at 16 the many starts cost more processor
time than at 32. Without Git's commit-graph file the gain is the same.

## What it can miss, and when to go back

Where both sides of a merge made the same change, the date still depends on the paths asked together, as it
did before; those are the 4 that differ. Six runs at once use more cores for a shorter time.

## Where the idea came from

The measurement itself: the cost followed the number of paths and not the number of commits.

## Commits or pull requests

The commit that adds this file.
