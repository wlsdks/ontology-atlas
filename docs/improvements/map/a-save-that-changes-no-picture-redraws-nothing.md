---
title: "A save that changes nothing drawn leaves the map alone"
doc_type: improvement
status: current
area: map
date: 2026-12-16
result: "all but one of 12,021 concepts keep their object across a save, where none did"
---

# A save that changes nothing drawn leaves the map alone

## The problem

Every save of a note made new lists of concepts and links for the screens, even when the saved text
draws nothing. Each part that remembers its work by the object it was given then started again, and
the map compared its whole graph to learn that nothing had moved.

## What we did

Each step now hands on what it handed on last time when the content is equal. When one concept
changed, the others keep their object. `src/shared/lib/identity/keep-if-equal.ts` does the
comparison. The map also builds once for one state of the folder: later news about marks and counts
is taken over in place.

## What it saved

On a generated folder of 12,021 notes, 12,020 concepts now keep their object across a save, where
none did (2026-11-29, median of seven saves). The first search after a save fell from 35.4 to 30.4
ms, the cost of any later key. The later steps name no time.

## What we compared it with

No comparison was recorded. Comparing inside every part that uses the lists would repeat the same
work.

## What it can miss, and when to go back

Two folders never share an object, so nothing leaks from one to another. A part that changes a list
in place would now change it for everybody; lists are treated as read-only.

## Where the idea came from

The rule React itself follows: same object, no work.

## Commits or pull requests

Commits `1cbe88201c`, `74cc516a5b` and `6763cae9d6`.
