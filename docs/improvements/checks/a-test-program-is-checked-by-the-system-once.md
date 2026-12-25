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

## A program killed while it is checked

The same day the Mac froze: the pointer moved and nothing else did. `syspolicyd`, the service that makes the
check, had crashed. macOS does not start it again within 20 minutes of its last start, and until then a new
program does not begin. Its log shows three such gaps on 25 December: 7 minutes, 15 minutes, and one ended by
switching the Mac off.

Seven tests need a program that is no script, since the system names a script after its shell. They copied one,
four of them the test program itself (320 MB, checked for 1.8 s). Some killed the copy and deleted its file at
once. After the Mac was started again, the service crashed five times in an hour, each time in the very second
such a copy was killed, by the crash reports of both. While the repaired tests ran it did not crash. **That is
strong evidence, not a proof:** causing it on purpose could freeze the Mac again.

`place_program` now places a small program of our own, compiled once from a few lines of C, and runs it once to
its end before the test has it. The old copies kept Apple's signature, for which macOS kills them, so three of the
tests had watched a program that was already dead. Our first repair signed a copy of `bash` anew. That ran on
macOS 27 and ended with SIGILL on the macOS 15 of our CI, where it failed eight tests on `main`: a pull request
starts no macOS job, and we had not started one by hand.
The one test that needs a listening server under the name `node` runs a hard link of itself.

## What it saved

The first run of a stand-in takes 4 ms instead of 230 ms. The two tests passed in each full run
since. We did not measure how much shorter a whole run became.

## What it can miss

- All stand-ins of one test program are one file, so its time and its rights are shared. A test that needs a file whose
  time it can set has to copy it. One test did, and now does.
- The first stand-in of each test program is still checked, and a Mac whose check hangs still fails, with a
  message that says so.

- `place_program` makes a new file each time, because the kernel names a process after the first name of a linked
  file. Each is still checked, once and to the end.

## Where the idea came from

Our own measurement.

## Commits or pull requests

The commits "fix(tests): make each stand-in program a link to one checked file" and "fix(tests): let macOS finish
its check of a program before a test ends it", and "fix(tests): compile the small test program instead of copying
bash".
