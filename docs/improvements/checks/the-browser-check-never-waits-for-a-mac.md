---
title: "The browser check never waits for a Mac"
doc_type: improvement
status: current
area: process
date: 2026-12-26
result: "browser jobs start within 2 s on Linux; on macOS 37% of them never got a machine"
---

# The browser check never waits for a Mac

## The problem

A release waits for one green run of every browser test. From 2026-12-22 to 26, 86 of its 234 jobs on
GitHub were cancelled without ever getting a macOS machine. Before that none were. Why
machines ran short is unknown; our own jobs did not fill our share when we looked.

## What we did

The tests drive Chromium with a stand-in for the app, so none needs a Mac. They now run on Linux
(`.github/workflows/e2e.yml`). The first full run there failed 51 of about 1,200 tests, for four reasons:

- The app itself: on Windows and Linux no key sent an answer. 28 tests found it.
- Tests pressed keys only a Mac has. `tests/e2e/system-keys.ts` now holds each system's keys.
- Pages guess the computer from the browser, and tests took the guess for a Mac.
- Chromium on Linux rounds letter widths, so lines wrapped elsewhere. `playwright.config.ts` turns that off.

## What it saved

| | macOS, three machines | Linux, four machines |
|---|---|---|
| Jobs that never got a machine | 86 of 234 | 0 of 15 |
| Wait for a machine | up to 710 s when it got one | 1 to 2 s |
| Slowest machine | 822 s | 785 s |

macOS: run 48949183428 and the jobs since 2026-12-22. Linux: three runs on 2026-12-26, the time from
run 51877677126, in which three tests still failed and were tried three times.

## What we compared it with

Running every test on our own Mac takes 12.5 minutes and works, but holds the Mac and depends on a
person. Fewer macOS machines would wait less often, not never.

## What it can miss, and when to go back

A fault only Chromium on a Mac shows. Authors still run the tests near their change on a Mac. Go back if
such a fault reaches a release.

## Where the idea came from

Our own suite ran on Linux until 2026-11-22. Orca's public workflows (MIT) run theirs there too; nothing
was copied.

## Commits or pull requests

The pull request that adds this file, with links to the runs. The app fault: #5360.
