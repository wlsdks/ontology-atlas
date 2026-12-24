---
title: "The structure rules read the source fewer times"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "the two tests that read all the Rust source take 8.5 s of processor time instead of 17"
---

# The structure rules read the source fewer times

## The problem

Two test programs of `act-door` read every Rust file and run at nearly every Rust change. In two samples
of a Mac with several sessions at work they took 394 of the 1,170 s that Rust tests ran for. Reading and
parsing the shipped source is about 0.5 s of that; the rest was work done again.

## What we did

Sampling the running tests named each cause:

- The list of files the app writes compared every path of every function with every helper that writes,
  cutting both names each time. Helpers are now found by the last part of their name.
- One rule read what a module spells four times, and the rule on every file read each file twice. Each
  now reads once.
- Files were parsed into a syntax tree only to be turned back into tokens. They are read as tokens.
- Each text in the source went through the parser again to learn its value.
- The rule on events read every module, then dropped those that do not use Tauri. It now asks that first.

No rule changed.

## What it saved

Processor time, three runs each, debug build, on an 18-core Mac in use (2026-12-24):

| Test | Before | After |
|---|---|---|
| the list of files the app writes | 5.0 s | 2.5 s |
| operations and shrinking lists | 12.2 s | 6.0 s |

## What we compared it with

Compiling these tests with optimization: at most 10% less, for 30 to 45 s more of building.

## What it can miss, and when to go back

Rules still read a module's words once each, about a quarter of what is left. Keeping them with the
module would end that, at the price of a type both test programs share. A file that is made of valid tokens but
is not valid Rust no longer fails here; the compiler names it.

## Where the idea came from

Sampling, not reading: the first guess, that parsing is the cost, was wrong.

## Commits or pull requests

The commits that add this file.
