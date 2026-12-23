---
title: "The changed lines of a finding are checked for secrets back from the file"
doc_type: improvement
status: current
area: git
date: 2026-12-24
result: "opening the changed lines of one finding: 6.2 s to 0.70 s (median of 71 on this repository)"
---

# The changed lines of a finding are checked for secrets back from the file

## The problem

"Find what the ontology misses" shows the code that changed after a sentence was written. Before it
shows a line, Atlas makes sure that no text of a secret file, such as `.env`, is in it, also when that
text moved to another file in between. On this repository a finding took 5 to 13 s to open.

One traced finding took 10.7 s, and 6.7 s of it was one Git command. It followed every secret file
forwards: for each of about 340 commits that touched one, Git compared all files that commit removed
and added, to see where the text went. So the time grew with the history.

## What we did

The question is about one file, so we ask it from that file. Atlas lists the commits where this file
was new, was replaced or was mostly rewritten, and asks Git only there where its text came from
(`src-tauri/src/git/document/withheld/origin.rs`). It then asks the same of that source. The secret
files' own lines are collected at the same time (`src-tauri/src/git/recheck.rs`).

## What it saved

All 71 findings of a clone of this repository, an optimized build, one run each, on an 18-core Mac
while other work ran:

| | Median | Slowest | Over 1 s |
|---|---|---|---|
| Before | 6.2 s | 13.0 s | 70 |
| After | 0.70 s | 1.26 s | 1 |

The same 17 were withheld and the other 54 showed the same lines.

## What we compared it with

Running the old commands side by side gave 4.8 s. Reading only the last commits would be faster, but
would miss a secret that moved earlier.

## What it can miss, and when to go back

It is as strict as before: 2,400 names in six made-up histories and four ranges of this one got the
same answer both ways. A folder, a text that is not on the computer, or a file replaced in more than
200 commits is still followed forwards, at the old speed. Go back if the two ways ever disagree; a test
compares them.

## Where the idea came from

Our own trace of the Git commands. No outside source.

## Commits or pull requests

The commit that adds this file.
