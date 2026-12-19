---
title: "Windows and macOS test only the Rust code a change can reach"
doc_type: improvement
status: current
area: process
date: 2026-12-11
result: "not measured after; before it, Windows alone cost 1,160 machine minutes in 39 hours"
---

# Windows and macOS test only the Rust code a change can reach

## The problem

The Windows workflow cost 1,160 machine minutes in 39 hours, more than any other. Each pull request
tested every crate (a unit of Rust code) on both systems. 11 of its 28 runs were new version
numbers, with nothing else changed on the Rust side.

## What we did

A first job asks Cargo which crates changed and which crates use them. It also reads the folder
names and repository paths that Rust files mention, because a test can read a file without importing
it. Each following job runs its share or nothing. A change of version numbers alone runs no Rust
job. The code is in `scripts/ci/rust-impact.mjs` and `scripts/ci/rust-test-crates.mjs`.

## What it saved

We found no total after the change. The rule was proven on a real release difference, which then
selected no Rust job.

## What we compared it with

Testing everything on each pull request, the state before. A release still requires a full run on
its own commit.

## What it can miss, and when to go back

A file that a test reads through a path no Rust text names. The full run before a release is the
safety net. Until 2026-12-19 the list of files that start the workflow was kept by hand and missed
the files Rust reads elsewhere: a hand edit of a type file that Rust writes ran no Rust test. A test
now fails when a file a crate reads does not start the workflow, and a local check runs that crate.

## Where the idea came from

Cargo's own description of the workspace.

## Commits or pull requests

Commits `6cd4b9572b` and `f7adc98f2d`.
