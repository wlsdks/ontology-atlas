---
title: "Before a folder leaves the list, Atlas says what goes with it, by the code that takes it"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; the page no longer guesses, and an answer that could not be found is said"
---

# Before a folder leaves the list, Atlas says what goes with it, by the code that takes it

## The problem

[Taking a folder off the list](a-folder-off-the-list-stays-off.md) can take the code another map reads.
The page warned about that by comparing paths as text, and was wrong in three ways. It misjudged a map
whose nearer folder stayed. It said nothing for a map in `docs/ontology`. And the list of missing folders had
no warning at all.

## What we did

The page asks Rust, which answers with the same rule that does the removal. The answer and the act cannot
differ. If the answer cannot be found, the question says that it could not check.

Permissions no row showed can no longer pile up. A folder that was picked and then turned down is not
recorded, connected code goes with its last map, and "Clear all" empties everything.

## What it saved

Not measured in time. The guess on the page is gone.

## What we compared it with

Making the guess better. It would remain a second copy of a rule that decides what may be read.

## What it can miss, and when to go back

The first version brought two faults, and a second review found them. A map whose connections could not be
read counted as reading nothing, so removing another map took its code. "Unknown" is now an answer of its
own. And opening a listed map by picking its project no longer recorded the project, so its code was gone
at the next start.

The undo copies had an older fault: one file that vanished ended the deletion, and the removal said it had
succeeded. Later, one store that could not be marked stopped "Clear all" before the permissions, with
the rows already gone. The permissions now go anyway, and the store is reported.

A removed folder can still be read until Atlas quits, and the sentences now say so. The removal is not
yet an act with a written receipt. The installed app was not tried.

## Where the idea came from

The review of the part before it.

## Commits or pull requests

In pull request #5112, not merged yet when this was written: `9d118fa6cb`, `915913f0dd`, `cd6810018a`, `d9491ade1a`, `e5a2c15553`. Slice S29, part 3.
