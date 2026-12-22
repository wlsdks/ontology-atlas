---
title: "A save in the source leaves a running browser test alone"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "under steady saves a test failed 3 of 3 times, and now passes 3 of 3"
---

# A save in the source leaves a running browser test alone

## The problem

A browser test opened a folder, and the map stayed empty for a minute. Nothing was wrong with the
app. Someone had saved a source file in the same checkout, and the development server swapped the
new code into the open page. A swap that reaches the code holding the folder ends what that code was
doing, so a folder that was still opening never arrived. The failure named the folder, not the save.

## What we did

The server a browser test starts for itself no longer watches any file (`playwright.config.ts` sets
`ATLAS_DEV_SERVER_WATCH=off`, `vite.config.ts` reads it). `pnpm dev` still follows every save.

## What it saved

Three runs each of the folder switch test, with a line of source saved every 1.5 seconds
(2026-12-22, a shared Mac): with watching all three failed as reported, without watching all three
passed, through 40 or 41 saves each.

## What we compared it with

Turning hot updates off altogether. The server also uses that connection to reload the page when it
prepares a library late, so a first run could then stop on a missing file.

## What it can miss, and when to go back

A file the page asks for the first time is still read as it is at that moment, so a large edit during
a run can mix old and new code. A server you started yourself and name in `PLAYWRIGHT_BASE_URL`
still follows saves. The built folders have neither problem.

## Where the idea came from

Our own failing run. [Vite's `server.watch`](https://vite.dev/config/server-options#server-watch)
has the option.

## Commits or pull requests

Commit `ec0e1d11f2`.
