---
title: "The state of a code base is read from Git's own list"
doc_type: improvement
status: current
area: mcp
date: 2026-11-28
result: "connecting a repository: from 940 to 490 ms on ours, and no limit on its size"
---

# The state of a code base is read from Git's own list

## The problem

The server notes which state of the code a description was checked against. It hashed every file for
that and stopped at 16,000 files, so the state of a larger repository was never fully seen.

## What we did

Git already keeps a hash of every file. One call lists them, and only the files Git reports as
changed are read. A folder without Git is judged by sizes and times, and no file is read.

## What it saved

The middle of three runs, second call: our repository 940, then 490 ms; 50,000 files in Git 727,
then 329 ms; 50,000 files without Git 1,016, then 431 ms (2026-11-28).

## What we compared it with

Reading every file, the state before. No other way was recorded.

## What it can miss, and when to go back

In a folder without Git, a file changed without a new size or time is not seen. The new form of the
note does not match an old one, so each description was once reported as changed.

## Where the idea came from

Git's index.

## Commits or pull requests

Commit `a8cbb9f56f`.
