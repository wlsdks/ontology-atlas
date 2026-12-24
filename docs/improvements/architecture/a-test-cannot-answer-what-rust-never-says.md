---
title: "A test cannot give an answer that Rust never gives"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured in time; the type check refused 43 lines of tests, and a rule names seven test files of the next slice"
---

# A test cannot give an answer that Rust never gives

## The problem

Most tests of the page run without Rust, so a stand-in answers in its place. Those stand-ins were written
by hand and could answer anything. Some gave Monitor's board without fields that Rust always sends. They
compiled and passed. Such a test proves the page against an answer that never comes.

## What we did

A stand-in now has the type that Rust's own operation gives the page (`tests/helpers/fake-operations.ts`).
That holds for refusals too, and for tests in a browser. An answer Rust cannot give does not compile. A
structure rule, T2, refuses a stand-in written the old way and says what to use. A page test keeps its
answers in its own file, so a new operation changes no shared stand-in.

## What it saved

Not measured in time. When every stand-in of an operation had moved, the type check refused 43 lines of
tests.

The same day the next slice, [three reads](the-run-history-is-read-in-rust.md), was joined to this one.
It had been built apart, in the old way. Run on it afterwards, T2 names seven of its test files. They
were changed by hand while joining, one was overlooked, and T2 named it.

## What we compared it with

Stand-ins by hand, checked by a reader. That is how the boards without fields came to pass.

## What it can miss, and when to go back

The type says which answers are possible, not which are true. A stand-in can still give a board that no
computer would have.

An old command that is not an operation yet is still answered by hand. So is the script that takes the
website's pictures: it is JavaScript, which no compiler reads here.

## Where the idea came from

The trial of 2026-12-24 made it a step of its own. Making test answers from the contract's types is a
common practice.

## Commits or pull requests

`e25dd5fb13`, and `b25bb7ea6b` for the joining, on a branch and not on `main` when this was written.
Slice S34, part 4.
