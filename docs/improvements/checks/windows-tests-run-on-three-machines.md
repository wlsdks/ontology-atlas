---
title: "The Windows tests run on three machines"
doc_type: improvement
status: superseded
area: process
date: 2026-12-19
result: "expected: the longest part from 1,090 s to about 620 s; not measured yet"
superseded_by: docs/improvements/checks/one-whole-run-checks-windows-and-macos.md
---

# The Windows tests run on three machines

## The problem

The Rust test job on Windows was the longest of a pull request: 1,090 s in run 50441913770. Of that,
617 s ran 2,841 tests and 228 s built them.

## What we did

nextest gives each test to one of three machines by the hash of its name. The job `Test Rust on
Windows` passes only when all three did. Temporary files go to the D: drive, where the checkout is,
rather than the system disk. The job is in `.github/workflows/windows-beta-check.yml`.

## What it saved

Expected, not measured: about 620 s for the longest part. By that run's times the parts hold 960,
672 and 748 of its 2,391 test-seconds. Each part still builds every test program, so three machines
work for about 28 minutes where one worked for 18. Whether D: is faster is not measured either.

## What we compared it with

One machine that builds an archive for the others, which must finish and upload before any test
starts. Splitting by crate, uneven because the app holds a quarter of the time. One machine with the
tests of fewer crates, which the plan already does.

## What it can miss, and when to go back

A test that fails only beside one that is now in another part, and one that relies on the temporary
folder being on another drive. Return to one machine when the build, not the tests, is most of a
part.

## Where the idea came from

nextest, [partitioning](https://nexte.st/docs/ci-features/partitioning/); GitHub, [the runner's
drives](https://github.com/actions/runner-images).

## Commits or pull requests

Commit `0ce3c767fa`.
