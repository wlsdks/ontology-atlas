---
title: "A change the system did not report is found within a minute"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "not measured; changes missed by the folder watcher no longer stay hidden"
---

# A change the system did not report is found within a minute

## The problem

The system tells the app when a file changes, and it can lose such messages. A check once a minute
was meant to catch that. It had two gaps: it learned the state of the folder at its own first run,
so an earlier change was never seen, and it accepted everything when any other change had arrived in
that minute.

## What we did

Rust already holds the exact state of each note it read. The check now compares every file with that
and sends what differs, the same way as a normal change. When the watcher itself reports a fault,
the folder is read again at once. The code is in `src-tauri/crates/open-folder/src/open.rs`.

## What it saved

Not measured. When nothing changed, nothing is sent; before, the page received the times of all
files every minute.

## What we compared it with

The old comparison in the page, which had both gaps.

## What it can miss, and when to go back

Up to a minute can pass before a missed change shows. The check looks at times and sizes, with the
limits the file about file times describes.

## Where the idea came from

Our own reading of the old check, which showed the two gaps.

## Commits or pull requests

Commits `8dcfd9e2f8` and `cafc2c3b83`.
