---
title: "The run history, the last map check and the sign of a working agent are read in Rust"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured in speed; a newer Atlas's runs are told and not skipped, for about twice as many new lines as old ones"
---

# The run history, the last map check and the sign of a working agent are read in Rust

## The problem

The page still read three files of a folder by itself. It skipped the runs a newer Atlas had written
without a word. It called a newer map check damaged and then wrote over it.

## What we did

Each file has one reader in Rust and one operation. The history says how many lines a newer Atlas wrote
and how many are damaged, and a newer check is kept. A test lists every place where the page still reads
such a file.

## What it saved

No speed was measured. The first three commits below added 3,333 lines and took out 1,616, tests and written types
included, so this is more code, not less.

It was also the first use of [the one-line list](an-operation-is-registered-by-one-line.md). That part
held: three reads, three lines.

## What we compared it with

Leaving the page's readers and teaching each about newer files. The rule would then stand twice.

## What it can miss, and when to go back

What did not fit: each read writes out the same reasons why a folder may be refused, so three files are
nearly alike. The next slice is to end that.

The review found more than the build did. [Half an emoji](half-an-emoji-costs-no-record.md) cost a whole
run. "No runs yet" stood above "2 runs were written by a newer Atlas". A history that could not be read
passed for an empty one, and a recheck then asked again about what it had left. All are repaired.

Tests that had moved only a pretend clock now wait for a real program. With each answer held for 60 ms,
16 of 41 failed; none does now.

The history sends up to 500 whole lines and fails above 16 MiB. The design calls it no pattern to copy.
The page still reads six other kinds of file; three of them have no slice yet. The commits name no check in the installed app.

## Where the idea came from

Our own design, the S28 spec.

## Commits or pull requests

`a910a6f077`, `b9e5d84a78`, `fd8901b7d3`, `c5b15d8281`, `a78682f02f`, `e4733180a4`, on a branch and not on
`main` when this was written. Slice S28f, the last of S28.
