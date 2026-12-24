---
title: "A screen test gets a new page, not a new worker"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "screen tests take about half the processor work: 1,658 before and 825 after, in thousand million instructions, on 158 files"
---

# A screen test gets a new page, not a new worker

## The problem

On GitHub on 24 December, runs with many screen tests spent about half their time testing. The rest
went on getting ready. Each file started a new worker thread, which loaded the imitation browser
(jsdom), compiled the libraries again and only then ran. Sharing one page, as the tests without a
screen share their modules, helps only the half of the files that replace no module.

## What we did

A worker now stays for the next file and keeps the jsdom library and the compiled code. Each file
still gets a page, built-in objects and modules of its own (Vitest's `vmThreads`). A page in this mode
lacked some things a browser has, such as `crypto.subtle` and `performance.mark`;
`scripts/ci/vitest-page-environment.mjs` adds them, and puts back the environment variables and
listeners of the process after each file. Six files that change the time zone, replace the page's address or
document, or fake the clock that stamps events, keep a process of their own.

## What it saved

All 712 files, 6,479 tests, six workers on an 18-core Mac with other work running (2026-12-25):

| | Processor time | Instructions, thousand million | Runs |
|---|---|---|---|
| Before | 933 s | 6,723 | 1 |
| After | 407 and 408 s | 3,033 and 3,066 | 2 |

Processor time moves with what else the computer does; instructions barely do. The same tests passed by
name in three shuffled orders. The run before also translated more source files again, so these two rows
overstate the gain; the alternating runs below say half. Not measured on GitHub yet.

## What we compared it with

On 158 files from every layer, two runs each, in instructions: one page shared by the files that
allow it saved about 22 %; a lighter setup file 3 %; this 50 %.

## What it can miss, and when to go back

Node's own modules are shared by the files of one worker. A file whose text assigns to one runs alone
(`scripts/ci/vitest-isolation.mjs`); one that does it through a helper would reach the next.
`vitest-shared-context.contract.test.ts` plants a leak in every other place. A worker holds more memory: 6.7 GB at the peak with six workers, before 3.0 GB; one whose heap
passes 1 GB is replaced. If a CI machine runs out of memory, lower `vmMemoryLimit`, or
set the `jsdom` project back to `pool: 'threads'` and `environment: 'jsdom'`.

## Where the idea came from

Vitest's documentation of its [pools](https://vitest.dev/config/pool).

## Commits or pull requests

The commit `perf(tests): keep a screen test's worker for the next file`.
