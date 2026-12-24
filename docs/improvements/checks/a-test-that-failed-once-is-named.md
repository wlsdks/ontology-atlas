---
title: "A landing names the test that failed once"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "not measured; an unsteady test met while landing can now be found and repaired"
---

# A landing names the test that failed once

## The problem

A pull request that is behind `main` runs some tests again on the computer that lands it. When one fails
and passes the second time, it is unsteady, and the landing goes on. The log said only that a run had been
unsteady. The landing of #5147 on 24 December 2026 met such a test, and nobody can say which one it was,
so nobody could repair it. The cause is shown by the code: the output of the failed run was thrown away.

## What we did

The landing log keeps the lines of the failed run that name what failed, at most eight, and leaves out
the lines of tests that passed. When no line names a failure, it keeps the last eight. The code is
`namesOfFailure` in `scripts/lib/landing/pr-land/shared-tests.mjs`.

## What it saved

Not measured. No unsteady test had been met with it when this was written.

## What we compared it with

The change names no alternative.

## What it can miss, and when to go back

It knows a failure by how our test programs print one. Another program's failure shows only as its last
lines. The name stays in the log of one landing: nobody is told, and nothing counts how often a test does
this. [Setting a test aside](an-unsteady-test-is-set-aside-with-an-owner.md) is still a step for a person.

## Where the idea came from

The landing that could not be explained. No outside source.

## Commits or pull requests

#5149.
