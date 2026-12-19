---
title: "Slow system work no longer runs on the thread that draws the window"
doc_type: improvement
status: current
area: desktop
date: 2026-11-18
result: "15 commands for files and keys, and 26 others before them, no longer stop the window"
---

# Slow system work no longer runs on the thread that draws the window

## The problem

In a Tauri app, a command runs on the main thread unless it is written as `async`. That thread also
draws the window. Writing a file safely, asking Git or opening the key store stopped the whole app
until it was done.

## What we did

Those commands now wait for their work on other threads, through one helper. In September 26
commands moved, in November 15 more. A contract test reads the Rust source and wants a written
reason for each command that stays on the main thread. In December it found a search for programs on
slow disks and a helper program started at launch.

## What it saved

Before, `git_status` held the main thread for 129 to 158 ms and `git_history` for 135 ms; after, 0
(2026-09-28). For the 15 commands no time was taken.

## What we compared it with

No comparison was recorded. A command cannot simply be made fast enough: a network disk or a
question from the key store has no upper limit.

## What it can miss, and when to go back

Two writes to one file can now happen at once. Each writes a new file and then renames it, so the
file is always complete, and a test races two of them. Window dialogs must stay on the main thread.

## Where the idea came from

Tauri, [calling Rust](https://v2.tauri.app/develop/calling-rust/#async-commands).

## Commits or pull requests

Commits `1a9ab94318` and `897aeeff50`; pull request 2056.
