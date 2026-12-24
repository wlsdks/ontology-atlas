---
title: "No part of the app crate depends on itself through others"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "19 of 45 modules in one circle, now none; links between modules from 219 to 196"
---

# No part of the app crate depends on itself through others

## The problem

The app crate is the part of Atlas that holds what has no crate of its own yet. Its modules were to leave
it one by one. 19 of 45 could not: each needed another, and the way led back to the first. They could
leave only all together.

## What we did

Most links went by moving a thing to where its meaning is. Where a program is found on this computer, for
example, was asked of the agents' module, by Git too. It is a question about the computer and moved below
both. Six files about the open folder moved up, out of the module they had tied to it.

For the rest, the root of the app hands down what to run, so the lower module names nobody. A test
refuses the next circle and names its shortest way round
(`source-rules/tests/structure_rules/module_cycles.rs`).

## What it saved

Counted from the committed list of links on 2026-12-24:

| | Before | After |
|---|---|---|
| Modules in a circle | 19 of 45 | 0 |
| Pairs that need each other | 14 | 0 |
| Links | 219 | 196 |

Another change took it to 44 modules and 191 links. Nothing a person sees changed.

## What we compared it with

Joining modules until no circle is left. That hides it: the count falls and the code is as tied as before.

## What it can miss, and when to go back

The review found that a function handed down could be connected to nothing, and no test would notice, as
doing nothing looks like success. Four are now pinned by a test.

A function written in the root itself hides the link behind it from the test. The modules still reach
past each other's front doors: 175 of 652 references, counted before this change. For Git
[that has ended](the-app-asks-git-in-one-place.md).

## Where the idea came from

A review of the plan: [why nobody had seen it](../ways-of-working/a-plan-is-read-against-the-code.md).

## Commits or pull requests

Pull request #5056 (`77bcffbfc3`, `a5351af531`, `6b390fce02`, `fe249a26da`, `53f34ee476`, `489754b22e`),
not merged when this was written. Slice S31.
