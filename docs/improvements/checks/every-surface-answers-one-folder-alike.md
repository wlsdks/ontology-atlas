---
title: "Every screen answers the same question about a folder alike"
doc_type: improvement
status: current
area: analysis
date: 2026-12-19
result: "stopped 1 of 7 past defects it was tried on; found one live defect on its first run"
---

# Every screen answers the same question about a folder alike

## The problem

The map, its side panel, the list of unknowns and the project page each worked out for themselves what
a domain holds or what a capability needs. Eight past defects were two copies of one rule or
list that disagreed.

## What we did

One test takes a list of small folders, each with an awkward shape, such as a capability inside another
one. It asks every screen's own code the same questions about each folder and compares the answers. A
new screen or a new shape is one more row. The test is
`tests/contract/analysis/one-folder-one-answer.contract.test.ts`; the shapes are in
`tests/helpers/folder-shapes.ts`.

## What it saved

On its first run it showed that the side panel named a domain as a capability's owner when it only
depends on it; that was fixed. Put back one at a time, it stopped 1 of 7 past defects, and none of the
2 kept aside until it was finished. It takes about 4 s alone (2026-12-19, one run on a loaded Mac).

## What we compared it with

Making every screen call one shared function. That is better where it fits, and the right end for each
disagreement the test lists, but it is a change to each screen.

## What it can miss, and when to go back

It knows only the questions it was given. Most past defects of this kind were about lists outside the
folder, such as the safety table for Git commands, which it never reads. Two rules for counting what a
domain holds still differ where concepts are nested or shared; the test lists them.
The choice is made and not built: count every level down on every screen, since "2 capabilities"
beside a list of three is false, and let a file's own domain outrank another file that lists it.
Remove this check if a half year brings no finding.

## Where the idea came from

Comparing two programs that should agree on the same input is an old testing idea, differential testing.
We used no tool and no outside text.

## Commits or pull requests

Commits `50bafe78ad` and `8a88efe485`.
