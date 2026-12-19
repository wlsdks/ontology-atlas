---
title: "Tests wait for what happens, not for a fixed time"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "two Rust tests went from 6.0 and 5.06 s to 1.05 and 0.39 s"
---

# Tests wait for what happens, not for a fixed time

## The problem

A test that sleeps is too short on a busy machine, where the work may not have run yet, and wasted
on a quiet one. One Rust test slept 6 s to show that a stopped program never touches a file. Another
waited out the app's real limit of 5 s.

## What we did

The first test now notes the program's number and looks until that program is gone. The second
passes a limit of 300 ms to the same function the app calls with 5 s: any limit ends a program that
never answers, so the proof is the same. On the TypeScript side the sleeping cases use a faked
clock, where timers fire in the order the test names. `pnpm e2e:sleeps:check` counts fixed sleeps in
browser specs and lets the number only fall.

## What it saved

Local runs: 6.0 s and 5.06 s, then 1.05 s and 0.39 s (2026-12-11). What the faked clocks saved was
not measured.

## What we compared it with

No comparison was recorded. A longer sleep would make every run slower and still fail on a busier
day.

## What it can miss, and when to go back

A faked clock does not show how long something really takes. Tests about time itself stay real and
run alone.

## Where the idea came from

A common rule of test writing; the commits name no source.

## Commits or pull requests

Commits `6180d40022` and `69fcff5a6d`.
