---
title: "Nothing in the app wakes up only to look whether something changed"
doc_type: improvement
status: current
area: desktop
date: 2026-12-15
result: "hidden window: from 40 calls in ten minutes to 0"
---

# Nothing in the app wakes up only to look whether something changed

## The problem

Several parts looked at regular times whether there was something to do. The texts that say "5
minutes ago" renewed themselves in a window nobody could see. Waiting for another thread was done by
sleeping and looking again.

## What we did

One shared clock, `src/shared/lib/render-timing/use-visible-clock.ts`, has no timer while the window
is hidden and reads the time once when it returns. A thread that waits for another is now told when
it is its turn; `src-tauri/crates/model-calls/src/embed/turn_wait.rs` holds that.

## What it saved

Counted with a faked clock over ten hidden minutes: 20 calls from the 30-second clock and 10 from
each of two 60-second clocks before, 0 after (2026-12-15). Battery use was not measured.

## What we compared it with

The old way put back on purpose: a wait of 200 ms looked 141 and 10 times, and 2 and 2 times with
the signal.

## What it can miss, and when to go back

A signal that gets lost leaves a waiter asleep, so a waiting question keeps its upper limit. Work
that must happen on time, such as a planned run, keeps its clock when the window is hidden.

## Where the idea came from

Apple, [Energy Efficiency Guide for Mac
Apps](https://developer.apple.com/library/archive/documentation/Performance/Conceptual/power_efficiency_guidelines_osx/Timers.html).

## Commits or pull requests

Commits `0c77ed55ec`, `b3e3172fcf` and `5e93392bc3`.
