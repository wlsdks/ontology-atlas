---
title: "Memory the app has freed goes back to the system"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "20,000 files: peak from 131 to 91 MB in the main process"
---

# Memory the app has freed goes back to the system

## The problem

After a large folder was opened, the main process still counted 40 MiB that it had already freed, in
two of three runs. macOS keeps large freed blocks in a store of its own for the next use.

## What we did

The app's bundle switches that store off with the system's setting `MallocLargeCache=0` in
`src-tauri/Info.plist`. A month earlier we had done it for one part only: search by meaning holds
its numbers in a block taken directly from the system, which goes back when the search is closed.

## What it saved

Opening 20,000 files (2026-12-18): peak 131 MB before and 91 after, at rest 88 and 79 MB, with the
same opening times. The search part left 28 MB behind before and 1.6 to 2.0 MB after (2026-11-20).

## What we compared it with

Asking the system to clean up (`malloc_zone_pressure_relief`). It gave back 0 bytes, in the app and
in a small test program. `MallocSpaceEfficient=1` (2026-12-25): the main process holds 25 MB instead of
49 after every screen was opened, but eight threads that allocate at once wait three times as long,
487 ns a pair instead of 153 in a small program, and the app reads folders on many threads.

## What it can miss, and when to go back

The setting works only when the system starts the app, for example from the Finder. A tool that
starts the program directly has to set it itself: until 2026-12-25 the hidden test app (`pnpm walk`)
did not, and showed 69 to 162 MB where the app holds 49. Look again if a new macOS changes how it stores
blocks.

## Where the idea came from

Our own small test program.

## Commits or pull requests

Commits `042d2db558` and `d86198a0ae`.
