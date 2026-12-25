---
title: "A test starts Git itself, not Apple's launcher"
doc_type: improvement
status: current
area: process
date: 2026-12-26
result: "1,151 Git tests use 16 % less processor time: 1,109 s for two runs, from 1,325 s"
---

# A test starts Git itself, not Apple's launcher

## The problem

On a Mac, `/usr/bin/git` is not Git. It is a small program of Apple's that looks for Git and starts it, on every
call. The app had passed it by since 2026-12-24, but the tests' own calls and stand-ins had not. One Git test
starts Git 43 times on average (77 tests, 2026-12-26).

## What we did

`pnpm rust:test` asks the launcher once where Git is, and puts that folder first on the tests' `PATH`
(`withGitItself` in `scripts/ci/rust-test.mjs`). It does so only when the launcher is the first Git found.

## What it saved

1,151 tests of `hardened-git` and of the app's `git::`, on an 18-core Mac with other work beside it, in the order
launcher, itself, itself, launcher. Processor time 653 and 672 s with the launcher, 555 and 554 s without. The wait
was 53 and 59 s, then 52 and 49 s: other work can hide that part.

## What we compared it with

Leaving it, since the app was already right. Naming the path in every test: more places to forget.

## What it can miss, and when to go back

A fault that only the launcher causes. CI starts the same tests without this, and one test of `program.rs` sets
its own `PATH` to hold the launcher against Git itself. If a test passes here and fails in CI on macOS, look here first.

## Where the idea came from

Counting what one test does, for the [plan to make a change cheaper to check](../../specs/2026-12-26-less-work-for-one-change.md).

## Commits or pull requests

The branch `perf/less-work-for-one-change`.
