---
title: "An edit makes only its own machine code again"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "building the app's tests after a small edit takes 35 to 48% fewer instructions"
---

# An edit makes only its own machine code again

## The problem

Building the app's library was 29% of all processor time in two samples of a Mac with several sessions
at work. After one changed line in one function rustc made 181 of its 256 pieces of machine code again.
The app has about 2,500 pieces, and rustc joins the two smallest until 256 are left. An edit changes a
size, so other pieces are joined, and a joined piece with other parts is a new one.

## What we did

The app keeps up to 1,536 pieces in a development build (`codegen-units` in `src-tauri/Cargo.toml`).

## What it saved

Seven commits of a real branch replayed in order, the app's tests built at each; instructions the
compiler ran, in thousand millions (2026-12-25). They repeat within 0.5% on a Mac in use, where
seconds differed by half:

| Limit | Six rebuilds | The two smaller edits | Nothing to make again | From nothing |
|---|---|---|---|---|
| 256 (before) | 1,342 | 264 and 153 | 60 | 645 |
| 512 | 1,212 | 222 and 96 | 62 | |
| 1,024 | 1,121 | 176 and 84 | 69 | |
| 1,536 (now) | 1,101 | 166 and 79 | 76 | 663 |
| 2,048 | 1,115 | 162 and 85 | 82 | |

A build that keeps nothing for the next, as in CI, went from 587 to 601.

## What we compared it with

No limit at all: 24 pieces instead of 200 were made again, but rustc links each kept piece into two
folders, about 0.5 ms each, and seconds were no better. Optimizing the macro libraries: they are 2.4%
of a rebuild.

## What it can miss, and when to go back

An edit that changes types used everywhere still makes most pieces again: 421 before, 419 now. Reading,
checking and arranging the whole library, 60 in every build, stays until the library is split. When the
app has far fewer pieces than the limit, the line can go.

## Where the idea came from

rustc's own [notes on how it joins pieces](https://doc.rust-lang.org/stable/nightly-rustc/src/rustc_monomorphize/partitioning.rs.html).

## Commits or pull requests

The commit that adds this file.
