---
title: "An unsteady test is set aside for at most 14 days, with a named owner"
doc_type: improvement
status: current
area: process
date: 2026-11-22
result: "not measured; one unsteady file no longer stops every merge"
---

# An unsteady test is set aside for at most 14 days, with a named owner

## The problem

A test that sometimes fails with nothing wrong blocks every merge until somebody repairs it or
switches it off in place. A test switched off that way has no owner and no end.

## What we did

`tests/quarantine.json` lists whole files. Each entry names an owner, a reason, the run where the
file failed and then passed unchanged, an issue, and an end at most 14 days away. Ten entries at
most, and never one of the core journeys. A listed file does not stop a merge. `pnpm checks:changed`
leaves it out too, and one regular run still runs it so that its state is known.

## What it saved

Not measured.

## What we compared it with

Running a failed test again until it passes, refused: it hides the instability. Switching the test
off in the file, refused: nobody comes back to it.

## What it can miss, and when to go back

A listed file guards nothing while it is listed. Only the regular run looks at the date, so no merge
suddenly fails because a day has passed.

## Where the idea came from

Large projects use such lists; the commit names none.

## Commits or pull requests

Commits `b1f346e0df` and `da9ae8fe14`.
