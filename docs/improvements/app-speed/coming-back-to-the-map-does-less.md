---
title: "Coming back to the map does less"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "a return to the map takes 1.06 s of processor time instead of 1.62"
---

# Coming back to the map does less

## The problem

Going from another screen to the map cost 1.62 s of processor time each time, though nothing had
changed. Shown by comparing the map's pixels frame by frame: they changed once, 0.4 s after the press,
and the same picture was then drawn for another 1.5 s. A log of the app's native calls showed the
other half: the map counted the repository's workarounds from the disk again, 1.8 s for each return.

## What we did

- Once a motion has been over for 0.4 s, the map draws thirty frames a second until it rests, not the
  display's 120 (`use-topology-frame-loop.ts`).
- The app reads a file again for the count only if its size, times or number changed since the last
  read (`CountCache::findings_on_disk`, `src-tauri/src/workarounds/count/classified.rs`).
- The map shows the last count at once and draws again only for a different one
  (`use-workarounds-report.ts`). Before, each of twelve weeks drew the whole screen again.
- A map that starts with the workarounds open counts once, not twice.

## What it saved

Processor time of one return, the hidden test app on a clone of this repository, three returns each:

| | Before (one return) | After (mean of three) |
|---|---|---|
| App | 0.39 s | 0.17 s |
| Page | 0.61 s | 0.52 s |
| Drawing process | 0.62 s | 0.38 s |

## What we compared it with

Resting sooner than 1.2 s after a motion: about 25 motions run on clocks of their own, some of which
start late, and one could stop half way.

## What it can miss, and when to go back

A fade longer than 0.4 s ends at thirty frames a second. If one looks rough, record its activity as it
runs. A file is trusted unread only where `DiskSource::stamp` vouches for the volume, so on a network
or exFAT disk every file is still read.

## Where the idea came from

A trace of the three processes while the map returned.

## Commits or pull requests

The commits that add this file.
