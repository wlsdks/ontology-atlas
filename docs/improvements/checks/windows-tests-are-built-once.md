---
title: "The Windows tests are built once and run by four machines"
doc_type: improvement
status: current
area: process
date: 2026-12-29
result: "23 minutes from start to end in place of more than 40"
---

# The Windows tests are built once and run by four machines

## The problem

The Rust tests ran on one Windows machine with a limit of 40 minutes. On 29 December 2026 one
run of a branch needed 39.8 of them (run 52443654934, second attempt), and the next was cut off at the
limit without an answer (run 52446009885, first attempt).

An earlier attempt had shared the tests over three machines, and each built every test again. That cost
three builds for one answer, so it was taken back.

## What we did

One machine builds the test programs and packs them. Four machines unpack them and each runs a quarter.
The pack also carries the stand-in agent, a small program some tests start. Without it 13 of 6,492 tests
failed (run 52453139666).

## What it saved

23 minutes from start to end (run 52455890574, 29 December), where one machine took 39.8 or was cut off. The
build took 881 seconds and the four parts 378 to 506 seconds each; all 6,492 tests passed. The machine
time did not fall: 15 minutes and four parts of about 7, 44 in all.

## What we compared it with

A longer limit for one machine: nothing to build, but a release would wait for it. More than four parts:
each needs about two minutes to start, so the gain shrinks.

## What it can miss, and when to go back

A test that starts a program the pack does not hold fails on the four machines only. A missing file named
in `src-tauri/.config/nextest.toml` stops the build job, so it is seen at once. Go back when the tests are
short enough for one machine.

## Where the idea came from

nextest, [archiving and reusing builds](https://nexte.st/docs/ci-features/archiving/) and
[partitioning](https://nexte.st/docs/ci-features/partitioning/).

## Commits or pull requests

Commit `4552275a47`.
