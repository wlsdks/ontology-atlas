---
title: "Three threads read the files and all others parse them"
doc_type: improvement
status: current
area: mcp
date: 2026-11-28
result: "50,000 notes: from 7.9 to 12.8 s of processor time to 2.8 to 4.3 s, and sooner"
---

# Three threads read the files and all others parse them

## The problem

Reading 50,000 notes on all twelve cores looked like the fast way. Most of the processor time went
into waiting: macOS opens files under a lock, and the threads spend processor time while they wait
for it.

## What we did

Three threads open and read files. They hand the texts to all cores for parsing, which needs no
lock. The number is fixed and does not follow the number of cores, because the disk's lock is the
limit. It stands with its table in `src-tauri/crates/vault-document/src/reader_threads.rs`.

## What it saved

The first question on 50,000 notes: 1,210 to 1,643 ms and 7.9 to 12.8 s of processor time on every
core; 783 to 990 ms and 2.8 to 4.3 s with three readers (2026-11-28, two sets of questions, two runs
each).

## What we compared it with

One reader: as little processor time, and slower, 1.4 to 1.6 s. Four readers: more processor time
and no gain.

## What it can miss, and when to go back

The number was found on one Mac with its own disk. Another system or a network disk may want another
number. Measure before changing it.

## Where the idea came from

A recording of where the processor time went: 6,767 of about 8,900 busy samples were inside the call
that opens a file.

## Commits or pull requests

Commits `187ffb2013` and `266f6914d5`; the times are in
`docs/specs/2026-11-27-mcp-server-in-rust.md`.
