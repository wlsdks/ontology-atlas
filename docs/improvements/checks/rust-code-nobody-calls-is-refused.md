---
title: "Rust code and test files that nothing uses are refused"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a module, some eighteen functions and constants, five dependencies and five test files removed"
---

# Rust code and test files that nothing uses are refused

## The problem

The Rust compiler reports a private item nobody uses. It takes every public item of a library for
used, since another program might call it. It also builds a listed dependency that no code names.
And a file made for a test stays when the test goes.

## What we did

The contract test `unread-rust-code` reads the Rust sources as text, without comments and tests, and
refuses a public item that only its own definition names, and a dependency its crate never names.
`unread-fixtures` does the same for the files in `tests/fixtures/`, and `unplayed-mascot-rows` for
the mascot pictures, whose address the code builds from a row's name. An item that is public for a
test is listed with its purpose.

For the first cleanup we went further. In a copy, every public item that no other crate names was
made private to its crate, and the compiler then listed what is dead. That takes a minute and
follows real calls.

## What it saved

0.1 s for the Rust test and 0.7 s for the test files. A planted function, dependency and test file
each make a test fail (2026-12-19).

## What we compared it with

[cargo-machete](https://github.com/bnjbvr/cargo-machete), MIT, finds unused dependencies by text as
well, so it would be one more install and find nothing more.
[cargo-udeps](https://github.com/est31/cargo-udeps), MIT or Apache-2.0, asks the compiler but needs
an unfinished version of it and its own build.

## What it can miss, and when to go back

An item with a common name such as `new`, and code that is only called by other dead code. The copy
described above finds both; repeat it for a large cleanup.

## Where the idea came from

Our own cleanup of 2026-12-19.

## Commits or pull requests

Commits `bb00036f7b`, `2100a72fc9` and `ba99294739`.
