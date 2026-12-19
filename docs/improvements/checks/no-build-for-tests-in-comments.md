---
title: "CI no longer builds for tests in comments that do not exist"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "48 to 66 s less in each Windows and macOS test job"
---

# CI no longer builds for tests in comments that do not exist

## The problem

Rust can run the examples written in comments. After the normal tests, each job compiled every
library again for that step and ran nothing: the only example it listed is in generated data and is
marked to be skipped.

## What we did

Every library says `doctest = false` in its `Cargo.toml`, and no job runs the step. So that nobody
writes an example and believes it is tested, `rust-doc-tests.contract.test.ts` refuses a code block
in a comment that Rust would have compiled.

## What it saved

The step took 50 to 66 s of the Windows job and 48 to 66 s of the macOS job in four runs of
2026-12-18 and 19. On a Mac, after the tests' own build, 8.7 and 4.6 s.

## What we compared it with

Keeping the step for an example somebody might add. That costs every run; the check that reads the
comments costs under a second.

## What it can miss, and when to go back

An example that a macro writes into a comment is not read. A library that wants such tests leaves
the list and gets its step back.

## Where the idea came from

Cargo, [target settings](https://doc.rust-lang.org/cargo/reference/cargo-targets.html).

## Commits or pull requests

Commit `7f6e0eac95`.
