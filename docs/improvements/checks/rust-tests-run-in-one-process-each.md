---
title: "Rust tests run in a process each, many at a time"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "the whole Rust workspace went from 279 s to 91 s locally"
---

# Rust tests run in a process each, many at a time

## The problem

`cargo test` runs one test program after another. In CI, the programs added up to 189 s on macOS,
330 s on Windows and 140 s on Linux, and each job waited first for the slowest one.

## What we did

`cargo-nextest` starts every test in its own process and runs the programs side by side. Before the
change we read every lock the tests share: each guards state inside one process, so a process per
test keeps them correct. The version and settings are in `src-tauri/.config/nextest.toml`; CI takes
the program from its release page and checks its SHA-256.

## What it saved

On an M-series laptop, six at a time, the whole workspace took 279 s under `cargo test` and 91 s
under nextest on the same build, with the same results (2026-12-11). When local runs moved to it on
2026-12-17, a larger workspace took 296 s before and 166 s after on one warm build.

## What we compared it with

`cargo test`, the state before. It also hides the tests behind the first failing program.

## What it can miss, and when to go back

Tests in comments (doc-tests) are not its job. A test that relies on state another test left in the
same process fails, which is a fault of the test. One process a core can fill the machine, see the
file about sharing the cores.

## Where the idea came from

[cargo-nextest](https://github.com/nextest-rs/nextest), Apache-2.0 or MIT. It runs while developing
and is not part of the app.

## Commits or pull requests

Commits `edc2b916bb` and `d15ecd23c8`; pull request 4649.
