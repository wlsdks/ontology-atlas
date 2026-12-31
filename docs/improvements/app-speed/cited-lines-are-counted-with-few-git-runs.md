---
title: "Cited lines are counted with a few runs of Git"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "Counting the changed lines of 124 documents: 1,702 to 488 ms first, 664 to 183 ms again"
---

# Cited lines are counted with a few runs of Git

## The problem

Review says of each document how many of the lines it cites have changed. For that it asked Git who wrote
every line of all 124 documents, though most cite no line, and then asked for each cited file and each
commit whether the file was there. One visit of the screen started 777 Git programs.

## What we did

The texts of all documents are read in one run, and only those that cite a line are asked for their
history. For each commit one run lists all the files that matter, with the id of their content. Two files
with the same id hold the same bytes, so they are not compared
(`src-tauri/crates/document-recheck/src/recheck/cited.rs` and `cited/files_at.rs`).

## What it saved

A copy of this repository with 27,553 commits, on the owner's Mac while other work ran. The old and the
new program ran one after the other over the same files, and their full answers were compared.

| | Before | After |
|---|---|---|
| Counts of 124 documents, first | 1,702 ms | 488 ms |
| The same again | 664 ms | 183 ms |
| The changed lines of one document | 753 ms | 683 ms |

One run each.

## What we compared it with

Keeping the answers in memory. Git's own settings and attribute files can change such an answer without a
new commit, so a kept one could be wrong. Asking less needs no such care.

## What it can miss, and when to go back

The last row stays slow: before any changed line is shown, all commits since the check are searched for
secrets that were moved into the file. That search was left as it is. A name that is not plain ASCII is
asked alone, as before.

## Where the idea came from

A count of the Git programs that one visit starts.

## Commits or pull requests

The commit that adds this file.
