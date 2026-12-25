---
title: "Every screen is checked for work that goes on in a hidden window"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "a repeated look left running is named on all 17 screens; the covered app uses 0.1% of one core"
---

# Every screen is checked for work that goes on in a hidden window

## The problem

A report said the app used 0.37 of a core at rest. We could not repeat it. The one 0.37 on record
is 0.37% of a core, for the calls Monitor makes, so the unit was probably lost on the way; that is
likely, not shown. The search did show a gap: each part that looks again and again had its own test
for a hidden window, and nothing looked at a whole screen.

## What we did

A browser test opens every screen, hides the page, runs a minute of its clock and counts the calls
to Rust by name (`tests/e2e/app-shell/hidden-window-stays-quiet.spec.ts`). `pnpm walk` can now put
its window under the desktop or into the Dock (`window:covered`, `window:minimised`), so `idle:`
measures the processor there too.

## What it saved

No product code changed. Percent of one core over 240 s, all processes of the app, one run each on
an Apple M5 Pro in use by other work (2026-12-25):

| Screen | In sight | Covered |
|---|---|---|
| Monitor | 2.7 | 0.09 |
| Map | 0.7 | 0.10 |

Minimised, Monitor used 0.2 over a shorter run. Version 2.17.13 in sight used 1.6 on Monitor, and
once 48 for five seconds, at the time the Harness check wrote its files; that check runs once in the
interval the person chose, and a second watch of 400 s saw no such rise.

## What we compared it with

A limit on processor time in the shared checks: a busy machine changes that figure, not the count.

## What it can miss, and when to go back

Work in Rust that no page asks for, and a look the faked app refuses, which then comes only once a
minute; the spec answers two such looks itself. Opening the app is not rest: it takes 13 to 20 s of
processor time.

## Where the idea came from

Our own search for the 0.37.

## Commits or pull requests

The pull request that added the test. The 0.37%: `docs/architecture/migration.md`, S08.
