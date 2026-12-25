---
title: "A command that waits no longer holds up the others"
doc_type: improvement
status: current
area: desktop
date: 2026-12-21
result: "in a stand-alone model with 4 threads and 4 waiting commands: other work stood still for 403 ms, now 7 ms"
---

# A command that waits no longer holds up the others

## The problem

The app answers the page's requests ("commands") on a small fixed set of threads, one for each
processor core. The same threads carry everything else that runs in the background: an agent's
conversation, a download, a timer. 123 commands waited on a disk, on Git, on another program or on
a lock that such work holds, while they held one of those threads. As soon as as many of them
waited as there are threads, nothing else moved until one came back. On a computer with four
cores, four are enough.

## What we did

Each of those commands now tells the runtime, before it waits, that its thread is about to stand
still. The runtime then moves the other work to a spare thread. The call is one line around the
command's body, `in_place` in `src-tauri/crates/actor-kit/src/blocking.rs`. 14 commands that only work on values
in memory stay as they were, each listed with its reason in
`tests/contract/desktop/command-main-thread.contract.test.ts`, which refuses a new command that
waits without the call.

## What it saved

A stand-alone program with the same runtime (Tokio 1.53.3) ran commands that each wait 400 ms and
measured the longest pause of a task that ticks every 5 ms. With 4 threads and 4 commands the
pause was 403 ms before and 7 ms after; with 8 commands, 805 ms and 7 ms. With 2 commands it was
7 ms either way. One run each, on an 18-core Mac, 2026-12-21. The app itself was not measured.

## What we compared it with

Moving each command's work to the pool for waiting work (`run_blocking`, which other commands
already use): the same 7 to 8 ms, but every command becomes an `async fn`, and so does each test
that calls one.

## What it can miss, and when to go back

The contract sees a wait only in the command's own file. A wait in another file, or a lock that
other work keeps while it waits, is not seen: four such commands were found by review. The call
fails on a runtime with a single thread; the app's runtime has several.

## Where the idea came from

Tokio's own guide to work that waits: [`block_in_place`](https://docs.rs/tokio/latest/tokio/task/fn.block_in_place.html).

## Commits or pull requests

The commit that adds this file carries the figures; its pull request carries the program that
measured them.
