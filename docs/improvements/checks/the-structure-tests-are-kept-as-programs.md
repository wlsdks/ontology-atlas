---
title: "The tests that read our Rust sources are kept as programs"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "holding a Rust change to the structure rules: 9 s of processor time instead of 80 on one Mac"
---

# The tests that read our Rust sources are kept as programs

## The problem

Three test files hold our Rust to rules: which files the app may write, how its parts may depend on
each other, and which calls are refused. They read text, yet each Rust pull request compiled them with
two crates of the app. On GitHub the first two took 48 to 50 s in three runs of 24 December 2026, 32 to
38 s compiling. The third took 28 and 33 s, all but 2 s compiling.

## What we did

- The tests moved into a crate of their own, `source-rules`.
- One job builds them as programs, kept under a key of all they are built from. A pull request that
  leaves the rules alone compiles nothing.
- A kept program reads the checkout it is started in; the build refuses one that remembers another.
- A program that is missing, fails or ran no test fails the check.

The parts are `scripts/ci/source-rules.mjs` and `.github/workflows/checks.yml`.

## What it saved

Processor seconds **measured** on a busy Mac, one run each. Not measured on GitHub.

| Tests | Before | Now |
|---|---|---|
| Files and structure | 80 | 9 |
| Refused calls, after them | 13 | 3 |
| Building all, when a rule changed | in each | 45 |

**Counted** since 10 December 2026: 13 of 158 merges that touch Rust changed the first two test files.

## What we compared it with

The crate alone, without keeping programs: 45 s of compiling for each change. Stronger optimisation:
64 s of compiling to save 2 s of running.

## What it can miss, and when to go back

The refused-calls test still starts Clippy, so its machine needs the Rust tools. Go back if a kept
program ever passes a change that `cargo test -p source-rules` refuses.

## Where the idea came from

Our own [kept helper programs](a-program-is-built-once-for-the-same-sources.md) and Cargo's
[`--no-run`](https://doc.rust-lang.org/cargo/commands/cargo-test.html).

## Commits or pull requests

The commit that added this file. GitHub's seconds: runs 51639086008, 51638832173 and 51637518916.
