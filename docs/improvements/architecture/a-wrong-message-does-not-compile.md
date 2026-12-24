---
title: "A message the page could misread does not compile"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "23 wrong shapes are refused by the compiler; nineteen of them compiled before"
---

# A message the page could misread does not compile

## The problem

Rust and the page exchange messages. How a Rust type looks as a message was spelled by hand for each
one, and many wrong spellings compiled: a field left out when it is empty, a time without its zone, a
size without its unit, a number too large for JavaScript. The page then read something else than Rust
meant, and nobody was told.

## What we did

An author writes one word above a type, `#[wire(input)]` or `#[wire(output)]`. It writes the spelling
and refuses every other (`src-tauri/crates/wire-shape`). Each wrong shape has a small example that must
not compile, beside a right one that must.

## What it saved

Nothing in time; a build with it was not timed. The examples hold 23 wrong shapes. Nineteen of them
compiled under an empty stand-in for the word.

The page's types were written again without a difference, so no screen changed.

## What we compared it with

A test that walks the finished types. It reports later, needs a reader of its own, and must be kept in
step with the library that writes the messages.

## What it can miss, and when to go back

The first design named 14 wrong shapes. Building it showed that two of those had never compiled, and
others were missing. The review then found that the word could not be used in the very crate that holds
the contract.

18 older types of Monitor break the rules. They stand on a list that only shrinks. A number behind
another name can still hide its unit; a reviewer has to see that. If more than three new types must go
around the word by hand, it is too narrow, and the test is the better choice.

## Where the idea came from

Making a wrong state impossible to write is a common practice.

## Commits or pull requests

Pull request #5029 (`c2701f352b`, `5351abfe67`). Design and its limits: the S28 spec of 2026-12-24. Slice
S28a.
