---
title: "Tests wait for what happens, not for a fixed time"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "a browser test that watched a folder for 20 s went from 21.1 s to 1.2 s"
---

# Tests wait for what happens, not for a fixed time

## The problem

A test that sleeps is too short on a busy machine, where the work may not have run yet, and wasted
on a quiet one. One Rust test slept 6 s to show that a stopped program never touches a file. Another
waited out the app's real limit of 5 s. Browser tests that prove something does *not* happen, such as
a false warning, watched the screen for 1 to 60 real seconds.

## What we did

The first test now notes the program's number and looks until that program is gone. The second
passes a limit of 300 ms to the same function the app calls with 5 s: any limit ends a program that
never answers, so the proof is the same. On the TypeScript side the sleeping cases use a faked
clock, where timers fire in the order the test names. A browser test that proves an absence now moves
the page's own clock forward (`page.clock.runFor`), which fires every timer due in that span. `pnpm e2e:sleeps:check` counts fixed sleeps in
browser specs and lets the number only fall.

## What it saved

Rust, local runs: 6.0 s and 5.06 s, then 1.05 s and 0.39 s (2026-12-11). Browser, one local run each
at load 12 to 30 (2026-12-22): the folder watch 21.1 s, then 1.2 s; the Hex address test 10.6 s, then
6.0 s. The minute-long rest of the code reader takes 2.4 s. A warning planted for 0.15 s, which the old
look every half second could miss, now fails its test.

## What we compared it with

No comparison was recorded. A longer sleep would make every run slower and still fail on a busier
day.

## What it can miss, and when to go back

A faked clock does not show how long something really takes. Tests about time itself stay real and
run alone, and so do presses a fixed gap apart. The page's clock does not move work outside the page.

## Where the idea came from

A common rule of test writing; the commits name no source.

## Commits or pull requests

Commits `6180d40022` and `69fcff5a6d`; the browser tests changed on branch `fix/e2e-fixed-waits`.
