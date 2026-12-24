---
title: "Our tests take their temporary folders away"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "20,154 folders of 731 MB were left in about two weeks; the causes found are repaired"
---

# Our tests take their temporary folders away

## The problem

A test often makes a folder for its files in the system's temporary place. Many did not remove it. On
2026-12-25 one Mac held 20,154 such folders of ours, 731 MB. The oldest we looked at were from 12 December.
A day earlier a busy Mac had held 42,562 entries there.

## What we did

We counted the folders by the first part of their names, which leads to the test that makes them. One
helper of the agent memory tests had left about 33,000 of the 42,562, and ten other tests most of the rest.
They now use a folder that removes itself when the test ends.

The count after that repair showed two more: a test of the Windows installer, 658 folders, and a check of
the program that answers agents, 344. They are repaired too. A failed build still keeps the folder that its
message names.

## What it saved

Not measured in time. No run was counted after the last repair.

## What we compared it with

Leaving it to the system, which clears that place by its own rule. The folders grew faster.

## What it can miss, and when to go back

A test that is killed still leaves its folder, and a few names with single folders were not followed up. No
check refuses a new test that forgets. Count by name again if the place grows:
`ls "$TMPDIR" | sed 's/-[^-]*$//' | sort | uniq -c | sort -rn | head`.

## Where the idea came from

Tidying the Mac after a day of parallel work.

## Commits or pull requests

`879e9f31c1`, on `main`, and `416aaf9909`. The first holds the 42,562 and the 33,000. The other counts were
read by hand, and no log of them is in the repository.
