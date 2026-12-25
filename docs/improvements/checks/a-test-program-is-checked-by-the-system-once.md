---
title: "The system checks a test's small programs once, not once each"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "a stand-in program starts in 4 ms instead of 230 ms, and two app tests no longer reach their 60 s limit"
---

# The system checks a test's small programs once, not once each

## The problem

Two tests of the app failed now and then on a busy Mac. Each reached the limit of 60 seconds in which a stand-in
program has to begin. A stand-in is a small shell script that a test writes and starts in place of Claude Code
or of Git.

## The cause

macOS checks each new program file before its first run. A second run of the same file is not checked again. On
this 18-core Mac the first run of a new script took about 230 ms while the Mac was at rest. The checks wait for each other, so
with several test runs and builds at once they took far longer. Every test wrote its own file, so every test
paid.

## What we did

A test no longer writes a new program file. One script per test program is written, run once and so checked. Each
stand-in is a hard link to it, which is the same file under another name. The script reads what this
stand-in does from a text file beside it (`src-tauri/crates/test-git-settings/src/stand_in.rs`). The app's tests
and those of `hardened-git` share it.

## What it saved

The first run of a stand-in takes 4 ms instead of 230 ms. The two tests passed in each full run
since. We did not measure how much shorter a whole run became.

## What it can miss

- All stand-ins of one test program are one file, so its time and its rights are shared. A test that needs a file whose
  time it can set has to copy it. One test did, and now does.
- The first stand-in of each test program is still checked, and a Mac whose check hangs still fails, with a
  message that says so.

## Where the idea came from

Our own measurement.

## Commits or pull requests

The commit "fix(tests): make each stand-in program a link to one checked file".
