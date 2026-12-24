---
title: "A question the page asks is described once, and one command starts it"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "a new read went from 7 files and about 64 lines by hand to 5 files and about 46; the page types are generated"
---

# A question the page asks is described once, and one command starts it

## The problem

The page asks the Rust side for everything it shows. Each question was written three times: a command
in Rust, its name on a list, and its types again in TypeScript. Nothing compared them. When a field was
renamed in Rust, everything compiled and a row on the screen went empty.

## What we did

A question is now an operation: one Rust file with its name, input and answer. One catalogue holds them
all and one dispatcher answers them (`src-tauri/crates/act-door`). The page's types are written from
Rust, and a test fails when they differ. `pnpm operation:new` writes the files of a new one.

The old list still answers whatever has not moved, so the two stand side by side for a while.

## What it saved

For Monitor's twelve reads, 49 types written by hand are gone. A new read took 7 files and about 64
lines by hand, and then 5 and about 46. The command then wrote 2 files and 6 lines in 2 others, and
now [2 files and one line](an-operation-is-registered-by-one-line.md).

One changed line reaches a green check in 0.6 s in a small crate and 11 s in the app crate.

## What we compared it with

Moving all 291 old commands at once. We move one family at a time, and a command leaves the list in the
commit that adds its operation.

## What it can miss, and when to go back

First, all twelve old commands stayed beside the new ones "to be safe". Nothing could reach them, and
the tests that compared the two ran one function twice. A swapped field passed. The commands were
deleted, and the tests now name the expected answer.

An operation is not cheaper to add than an old command. [The trial](../ways-of-working/the-plan-was-tried-and-lost.md)
has the figures.

## Where the idea came from

A catalogue of typed messages behind one entry is a common practice.

## Commits or pull requests

Pull requests #4903 (`9ae197be70`, `d2efd3dda8`), #4990 (`c3ab5f303a`, `2ca3bac8be`, `5ccdea07e3`) and
#5010 (`68313088cc`, `7578f0df1e`). Slice S04.
