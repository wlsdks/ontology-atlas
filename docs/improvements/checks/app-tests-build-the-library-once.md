---
title: "A run of the app's Rust tests builds the app library once"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "building the tests after an edit: from 32 s of processor time to 20"
---

# A run of the app's Rust tests builds the app library once

## The problem

In 15 minutes of parallel agent work, compiling the app's library took 28% of the processor time,
more than anything else. Most runs of a few tests compiled it twice: once with its tests inside, and
once plain. Two things asked for the plain one. The program's `main.rs` has no test but was built
as if it had. One test file stood beside the app, although it used no part of it.

## What we did

`test = false` for the program in `src-tauri/Cargo.toml`, and the test file moved to the crate it
tests, `src-tauri/crates/open-folder/tests/app_agent_agree.rs`.

## What it saved

Building the app's tests after an edit of one function, one run each on an 18-core Mac in use
(2026-12-24): 31.9 s of processor time before, 20.0 after. With 36 tests run as well, the middle of
three: 43.3 and 35.0. The time a person waits was not compared, because other work ran beside it.

## What we compared it with

`--lib` on each command. It saves the same, but every person and agent has to remember it.

## What it can miss, and when to go back

A new file in `src-tauri/tests/` brings the second build back; the manifest says so. A test of the
app's public functions as a program sees them would need such a file.

## Where the idea came from

A list of every compiler process during those 15 minutes, with the command that started it.

## Commits or pull requests

The pull request that added this file.
