---
title: "Only a change with no way back goes through the door"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "134 of 312 commands change something, and beside Cleanup 3 of them need the door, where the plan named about 40"
---

# Only a change with no way back goes through the door

## The problem

The plan said that every change passes [one door](a-change-is-written-down-before-it-is-made.md). It named
about 40 commands to move. Its wording meant about 125, at about 200 lines each (an estimate).

## What we did

First an agent sorted all 312 commands. 134 change something, four of them Cleanup's. Of the other 130,
three end or destroy what no press brings back: one stops a server, two delete a fix's worktree. Two
more lost a text: Delete of a project and Restore of a file.

So the rule changed. A change with no way back passes the door. Every other change of a repository takes
a turn. Every change of a person's file states what it replaces.

- The two that lost a text now keep it, which helps a person more than a line in a log.
- One table gives the turns in order, and a press waits 30 seconds at most. It replaced the door's own
  table. Three of Git's and one of the server stop are still to go.

## What it saved

Not measured in time. Two changes are left to build behind the door.

## What we compared it with

- A smaller interface in front of the door. Two trial changes took 55 and 32 lines with it, 52 and 34
  without, and it cost 59 itself.
- A macro for failure codes: it saves about 13 lines a change, too few to pay.
- Turns alone. A turn cannot see files in a worktree that nobody has counted.

## What it can miss, and when to go back

The sorting read comments and about 30 bodies, not every command. No log line will name a pull.

In a review 10 threads asked for 15,000 turns. They got 9,660 with no overlap, and the rest ran out of
time. With the order rule broken on purpose there were 9,611 overlaps. But an author could forget the turn unnoticed. A function that writes is to
take the turn as an argument: **being built** when this was written.

A terminal or a second Atlas takes no turn. Look again if a bot may push, pull or restore.

## Where the idea came from

Our own count.

## Commits or pull requests

`a1284ab8c8`, `6bb938959a`, `c56457f27c`, `94fd0e0e71`, not on `main` when this was written. Counts: decision
`22feecfa`. The other figures come from two reports that are not in the repository. Slices S10, S36 (first
part) and S37; S13 was dropped.
