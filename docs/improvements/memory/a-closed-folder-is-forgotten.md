---
title: "The app forgets a folder when another one is opened"
doc_type: improvement
status: current
area: desktop
date: 2026-09-28
result: "after four changes of folder: from 94.8 to 58.8 MB of page memory"
---

# The app forgets a folder when another one is opened

## The problem

Two leaks. Each visit to the download page made a new 3D drawing context and kept it, with the whole
page it belonged to. And after a change of folder, old functions still pointed to the folder that
was closed.

## What we did

The download page borrows one 3D context for the whole session and gives it back. Functions that
live longer than a folder now ask for the current one and do not remember it; a lint rule refuses
the old form. The list of what was last known about each concept keeps a short hash for each, not
its content.

## What it saved

3D contexts after 20 visits: from 1 to 21 before, 1 and 1 after. Page memory with 12,000 notes 137.2
MB before, 108.7 after. After four changes between two folders of 5,000 notes 94.8 MB before, 58.8
after (pull request 2088, September 2026, Chromium without a window, after forced collection).

## What we compared it with

No comparison was recorded.

## What it can miss, and when to go back

A new function that remembers a folder in a way the rule does not know. The measurement after four
changes is the one that shows it; a single change looks normal.

In December 2026 the measurement showed it again: the list of what agents touch kept every concept
name of each folder left (2,002 for the test folder) until the app closed. It now lets them go
when another folder opens, unless an agent still works in the folder left.

## Where the idea came from

Our own heap recordings.

## Commits or pull requests

Pull request 2088.
