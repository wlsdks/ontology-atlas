---
title: "Asking when a file changed no longer fetches its text"
doc_type: improvement
status: current
area: desktop
date: 2026-08-09
result: "one changed file among 71: from 71 file reads to 1"
---

# Asking when a file changed no longer fetches its text

## The problem

To find out which file had changed, the app asked for each file. In the desktop app that request
brought the whole text along. One focus of the window moved 17.7 MB for 261 files in order to
compare dates. There was already a step that rebuilt only changed files, but it opened every file to
learn which those were.

## What we did

One request now returns the paths and times of the whole folder, and only files with another time
are opened. No new Rust code was needed: the request already existed and one of the two callers did
not use it.

## What it saved

With one changed file, 71 file requests before and 1 after; with none, 0. These are counts and are
the same on every machine. Times were taken too and not claimed, because the machine was busy with
other work while measuring (2026-08-09).

## What we compared it with

No comparison was recorded. Reading the same 71 files from disk takes 1.8 ms, so the disk was not
the cost.

## What it can miss, and when to go back

A file changed without a new time. Later versions compare more than the time. All this code has
since moved to Rust; the lesson stayed: count what crosses between two programs, not only how long
it takes.

## Where the idea came from

Our own count of the requests.

## Commits or pull requests

Commits `270e27763f` and `79d7e2e409`; pull requests 818 and 1004.
