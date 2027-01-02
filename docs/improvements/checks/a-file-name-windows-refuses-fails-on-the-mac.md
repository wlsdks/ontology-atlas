---
title: "A test that makes a file name Windows cannot have fails on the Mac it was written on"
doc_type: improvement
status: current
area: process
date: 2027-01-02
result: "the last three such faults now fail before the merge; all folders together take 12 more seconds of looking"
---

# A test that makes a file name Windows cannot have fails on the Mac it was written on

## The problem

Some tests plant a file whose name holds a quotation mark or a star, to see that Atlas and Git take it
as it is. macOS allows such a name and Windows does not. Pull requests run no test on Windows, so the
mistake showed only in the Windows run of `main`, after the merge. It was repaired there three times from
31 December 2026 to 2 January 2027, and twice before that since 20 December.

## What we did

Rust tests get their temporary folders under the name `tempfile`. That name now leads to a small crate
for tests only (`src-tauri/crates/test-tempfile`). As a folder goes away, it is looked through, and a name
Windows cannot have fails the test with the name and the two ways out: another name, or a test kept off
Windows.

A test that means such a name says so in its first line, with `allow_names_windows_cannot_have()`. That
function does not exist on Windows. A test that calls it and is not kept off Windows therefore fails
`pnpm rust:lint:windows`, which runs on a Mac and in pull requests.

## What it saved

Measured on an Apple silicon Mac on 2 January 2027, one run of every Rust test. The three tests, as they
were before their repairs, each fail. No test needed another change than the line that says so: 11,402
folders were looked through in 12 seconds added up, in a run of 509 seconds on many cores at once. The
middle folder took 0.5 ms.

## What we compared it with

The same look in `TestFolder`, the folder most app tests use: it would have seen one of the three. A search
for such names in the source: 901 texts matched, nearly all of them addresses, times and search patterns.
A Windows run before each merge: about 35 machine minutes a branch.

## What it can miss, and when to go back

A name that is gone again before the test ends, a folder made without `tempfile`, and the eight crates
whose shipped code uses `tempfile` itself. Paths spelled another way on Windows are the more common
fault, and this says nothing of them. Go back if tests are marked without a thought.

## Where the idea came from

The names are from Microsoft's
[Naming Files, Paths, and Namespaces](https://learn.microsoft.com/windows/win32/fileio/naming-a-file).

## Commits or pull requests

`4bb0c4c2e6`, `c09a554db0` and `d32ad0ce40` are the three repairs, `1870ec8446` and `ae1efd830d` the two
before. The commit that adds this file holds the change.
