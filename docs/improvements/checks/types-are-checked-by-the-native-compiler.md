---
title: "The build checks types with the native compiler"
doc_type: improvement
status: current
area: process
date: 2026-11-18
result: "a repeated build went from 69 to 162 s to 9 to 12 s"
---

# The build checks types with the native compiler

## The problem

`pnpm build` spent most of its time checking types with the older compiler written in JavaScript: 49
to 103 s on a first build and 61 to 150 s on a repeated one. Its notes for the next run were written
before the check, so a repeated build checked all 5,000 files again.

## What we did

The build runs the native TypeScript compiler first and then builds with the framework's own type
check switched off. The native one reads the same files in 3.6 s, or 1.2 s the second time. A type
error still stops the build; we planted one to see it.

## What it saved

Three runs each, on a machine with load 26 to 157 (2026-11-18). First build: 66 to 123 s before, 14
to 21 s after. Repeated build: 69 to 162 s before, 9 to 12 s after, with 1.2 GB of memory in place
of 3.0. The built files were the same.

## What we compared it with

The older compiler inside the build, which gave the figures above. Two CI workflows skip the check
in the build, since another job already runs it.

## What it can miss, and when to go back

A difference between the two compilers. The framework was replaced ten days later; the native check
stayed as `pnpm typecheck`.

## Where the idea came from

The TypeScript team's native compiler, Apache-2.0.

## Commits or pull requests

Commit `e3eb7b2384`.
