---
title: "A comment is no dependency: Rust tests run where a change reaches"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "a change to one of our crates selects 7 crates on average instead of 23; the tests it starts take half the time (calculated)"
---

# A comment is no dependency: Rust tests run where a change reaches

## The problem

A pull request tests the crates it changed and those that use them
([the rule](only-affected-rust-crates-are-tested.md)). On 25 December 2026 one that edited
`confined-files` tested 42 of 52 crates. Among them was `map-layout`, whose slow tests took 110 of the
267 s and which uses no other crate of ours.

The rule also counts a Rust file that names another crate's folder, because a test can read a file there
without importing the crate. One comment in a test of `map-layout` names the folder of
`organization-documents`. So a change to that crate, or to any crate below it, started the layout tests,
and then the tests of everything that uses `map-layout`.

A second fault made it wider. A crate that another needs only for its tests was treated as part of that
other crate, so the selection went on to everything built from it. `test-git-settings`, which only tests
use, selected 42 crates.

## What we did

In `scripts/ci/rust-impact.mjs`:

- comments are taken out before a file is read for folder names and paths;
- a crate that needs the changed one only for its tests is selected, and what is built from it is not,
  because its program cannot differ.

## What it saved

**Measured** over all 52 crates, each changed alone: 22.8 crates selected on average before, 7.1 after.

**Calculated** for the 53 merges since 23 December that changed Rust, with the test times of one full
run: 8.1 portable crates before and 5.2 after, and 129 s of tests before and 65 s after, summed over the
machine's four cores. Fifteen of the 53 need no portable Rust test at all. Not measured on GitHub yet.

## How we know nothing is missed

We asked Cargo for everything each crate's tests are built from (`cargo tree`, with normal, build and
test dependencies): 356 pairs of our crates. The new rule selects all of them. Three deliberate faults
(comments kept, test dependencies treated as others, test dependencies ignored) each turned a test red.

## What it can miss, and when to go back

As before, a path that a test puts together at run time is not seen. Main's whole run, every four hours,
tests every crate. Go back if that run finds a fault in a crate that a pull request should have selected.

## Where the idea came from

The names of the slowest tests in a pull request that had nothing to do with them.

## Commits or pull requests

Branch `fix/rust-tests-of-what-changed`; pull request head `d4cd1a207` is the example.
