---
title: "A folder of projects is named without asking the disk the same thing again"
doc_type: improvement
status: current
area: projects
date: 2026-12-26
result: "names of 1,000 projects: 65 ms to 48 ms on a Mac"
---

# A folder of projects is named without asking the disk the same thing again

## The problem

When a person picks a folder that holds many projects, Atlas looks into each one and lists them. Before it
reads anything it makes sure that every folder on the way is a real folder on this disk: no link that leads
out, and nothing that lies only in the cloud. It did so anew for every question. For one repository in
`team/shop` that was 29 questions about 4 names, before its name could be shown.

On a Mac this did not show. On the Windows computers of our CI, where opening a file costs far more, 1,000
projects took 1.1 and 1.5 s against a limit of 0.4 s.

## What we did

One look at one folder keeps what it learned of each name until it ends (`AskedOnce` in
`src-tauri/crates/folder-projects/src/asking.rs`). What kind of thing a name is and whether it is only in the
cloud came from the same question to the system, so they are now asked together.

## What it saved

The test `a_thousand_projects_are_named_at_once_and_told_apart_in_two_seconds`, five runs each on the owner's
Mac:

| | Names | Names and details |
|---|---|---|
| Before | 61 to 68 ms | 154 to 182 ms |
| After | 47 to 50 ms | 132 to 135 ms |

The time on Windows after the change is on the pull request, where the whole Windows run measures it.

## What it can miss

A folder that is replaced by a link while one look at it runs is not noticed by that look. A look takes well
under a millisecond, and as long as the disk hangs on a disk that does; Atlas then drops its answer. The next look
asks anew. The questions before were also asked one after the other, so there was such a moment before too, only
shorter.

## Where the idea came from

A whole test run on Windows that failed twice.

## Commits or pull requests

The commit that adds this file.
