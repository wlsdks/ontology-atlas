---
title: "A change that leaves the helper program as it was starts none of its tests"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "calculated: a setting for development builds starts under a second of tests instead of 5.1 machine minutes"
---

# A change that leaves the helper program as it was starts none of its tests

## The problem

About 250 test files ask a small Rust program, `site-data`, for answers about a folder. A change to any
file the program is built from started all of them. Two of those files are shared with the app:
`src-tauri/Cargo.toml` holds the settings of every build and `src-tauri/Cargo.lock` the versions of every
library. Pull request #5144 changed only how a development build is made. The program stayed the same,
and all of its tests ran.

## What we did

GitHub already stores the built program under a key made of what reaches it, and that key leaves out the
app's own part of the two files. The planner now asks the same rule about the file before and
after the change. If the program's part is equal, the file starts none of the program's tests. Tests that
read the file for another reason still run, such as the one that compares the app's version.

The planning machine holds no old file contents. It fetches the old text of both files in one request,
and only when a change edits one of them. If it cannot, everything runs as before.

The parts are `scripts/lib/ci/known-against-base.mjs` and `programPart` in
`scripts/lib/packaging/program-inputs.mjs`.

## What it saved

**Calculated** from the stored seconds of each test file, with 2.5 tests at once on a GitHub machine: an
edit of either shared file alone starts 257 or 256 test files, 5.1 minutes, when the program changes, and 4 or 3
files, under a second, when it does not.

**Counted** on 107 pull request heads of 24 December 2026: 35 edited one of the two files, and for 33
the program's part of at least one was as before. **Calculated**: the tests of all 107 would have
taken 531 machine minutes instead of 546, because most of those heads also changed other files that
start the same tests.

**Measured** in a copy without old contents, on one computer: one request for both files, 0.2 s in
all, and from GitHub 0.6 s against 0.1 s once the text was there (2026-12-25).

## What we compared it with

Building the key of the whole old checkout: the same answer, but it needs every source file of the
program from before the change. An edited source file always makes another program, so only the two
shared files need reading.

## What it can miss, and when to go back

A setting that reaches the program although the key leaves it out. The stored program would then be
wrong too, and the step that stores it compares the key with what the build read. Go back if that step
ever names a file.

## Where the idea came from

Our own count of what started the tests of pull request #5144.

## Commits or pull requests

The commit that added this file.
