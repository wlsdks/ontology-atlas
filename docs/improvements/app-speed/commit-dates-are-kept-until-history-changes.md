---
title: "Dates from Git are read again only when the history changed"
doc_type: improvement
status: current
area: git
date: 2026-12-16
result: "a repeated health question went from 1,030 to 118 ms"
---

# Dates from Git are read again only when the history changed

## The problem

The app and the agents' server often ask when a file was last changed in Git. Git answers by walking
through up to 3,000 commits. Every save asked again, though a save does not change the history.

## What we did

The dates are kept together with the state of the history they were read from: the current commit
and the few files that can change what Git sees. While that is the same, a date is taken from
memory, and only a new path makes Git walk. A walk during which the history moved is not kept. In
the app this is `src-tauri/crates/document-recheck/src/kept_dates.rs`.

Since 2026-12-31 the same is done for the commits at which descriptions were last checked. All of them
are compared with the current one in one run of Git for up to 32, and the answer is kept until the
history changes (`src-tauri/crates/document-recheck/src/evidence/checked_code.rs`).

## What it saved

In the server, a repeated health question took 1,030 ms before and 118 ms after, a repeated brief
1,010 and 126 ms (pull request 1807, September 2026). For the app's part of December no time was
written down.

A related case: for 12,000 notes in one folder Git compares every file with every asked path and
passed our limit of five minutes. Asking for the folder by name takes 36 s (2026-12-17).

Comparing 60 commits, spread over the last 6,000 of this repository, took 1.35 to 1.41 s with one run
each and 0.38 to 0.39 s in two runs (2026-12-31, three tries, Git alone). The first form asked on every
refresh; the kept one asks once for each new commit.

## What we compared it with

No comparison was recorded. Keeping dates for a fixed time would show a new commit late.

## What it can miss, and when to go back

Memory, so the kept dates end at 100,000 paths and four repositories. A repository changed in a way
the listed files do not show.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `de827ae85d` and `ad9ed4537e`; pull request 1807.
