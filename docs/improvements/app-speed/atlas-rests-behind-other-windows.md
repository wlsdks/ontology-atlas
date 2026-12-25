---
title: "Atlas rests while other programs' windows hide it"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "Work behind another window: 0.2% of one core instead of 4.4%"
---

# Atlas rests while other programs' windows hide it

## The problem

Every screen stops reading and drawing when the system says its window is hidden. macOS says that
only when it is sure. It calls a window visible behind another of exactly its size, which is how two
full-size windows stand, so Atlas went on working where nobody could see it.

## What we did

While its window has no focus, the page asks to be told when solid windows of other programs hide
every point of it or no longer do. Rust looks, once a second and four times while it is hidden, and
answers only what is new (`src-tauri/src/app_shell/covered_window.rs`). After ten hidden seconds the
page says so where every screen already looks (`src/shared/lib/desktop-shell/tauri-covered-window.ts`).
It moves again at once when one edge shows. The last picture stays, so nothing is blank. No title or
content of another window is read.

## What it saved

Percent of one core, all processes of the installed app with the programs it starts, on an Apple M5
Pro in use by several agents (2026-12-25), Work behind another program's window of the same size, one
run each:

| | Mean | Highest five seconds |
|---|---|---|
| [Branches compared only where shown](branches-are-compared-only-where-shown.md), 50 s | 4.4 | 9.2 |
| With this too, 50 s | 0.2 | 0.6 |

One look costs 0.07 ms of processor time with 11 windows open.

## What we compared it with

Asking from the page four times a second: 0.85% of one core, most of it carrying the answers. Hiding
the web view itself: it would be blank for a moment on return. Resting at once: coming back reads
everything again, 2 to 4 s of processor time, a loss for a person who steps between two windows.

## What it can miss, and when to go back

A see-through window that calls itself solid stops Atlas in plain sight until the person turns to it.
macOS only; Windows and Linux were not looked at. If macOS reports such a window as covered, this goes.

## Where the idea came from

Test windows of several sizes placed behind another program's, each asking macOS whether it was
visible.

## Commits or pull requests

The pull request that added this file. Decision `fcd01b36`.
