---
title: "The test of a fix is shown to fail on the code before the fix"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "12 of 29 merged fixes had a new test that also passed on the old code"
---

# The test of a fix is shown to fail on the code before the fix

## The problem

A test written together with its code can pass without proving anything. Nobody sees that from a
green run.

## What we did

`pnpm tests:fail-first` takes each `fix:` commit of a branch, puts its new test cases on the commit
before it and runs them there. A case that passes on the old code proved nothing about the fix.
`pnpm review:facts` shows the reviewer which ones those are. The code is in
`scripts/quality/fail-first/`.

## What it saved

We ran it on 29 fixes that had been merged: 12 had a new case that also passed on the old code. A
fix takes 10 s in the median (2026-12-19).

## What we compared it with

A coverage target. It says that a line ran, not that anything checked it.

## What it can miss, and when to go back

Rust and browser tests, which it lists and does not run. A new feature, which has no earlier
behaviour. It reports and blocks nothing, because some such cases are right: they hold a behaviour
the fix must keep.

## Where the idea came from

Meta, [tests written to fail before a change
lands](https://engineering.fb.com/2026/10/29/security/catching-bugs-before-they-land-jittestings-human-on-the-loop-approach-at-full-scale/),
read for the idea.

## Commits or pull requests

Commits `661c4fb2f6` and `4f8e38c639`.
