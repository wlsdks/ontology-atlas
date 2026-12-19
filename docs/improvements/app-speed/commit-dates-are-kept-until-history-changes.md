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
the app this is `src-tauri/src/git/kept_dates.rs`.

## What it saved

In the server, a repeated health question took 1,030 ms before and 118 ms after, a repeated brief
1,010 and 126 ms (pull request 1807, September 2026). For the app's part of December no time was
written down.

A related case: for 12,000 notes in one folder Git compares every file with every asked path and
passed our limit of five minutes. Asking for the folder by name takes 36 s (2026-12-17).

## What we compared it with

No comparison was recorded. Keeping dates for a fixed time would show a new commit late.

## What it can miss, and when to go back

Memory, so the kept dates end at 100,000 paths and four repositories. A repository changed in a way
the listed files do not show.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `de827ae85d` and `ad9ed4537e`; pull request 1807.
