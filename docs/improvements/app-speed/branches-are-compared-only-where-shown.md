---
title: "Branches are compared only where a screen says what collides"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "Work behind another window: 4.4% of one core instead of 13.1%"
---

# Branches are compared only where a screen says what collides

## The problem

The Worktrees tab says how many pairs of branches collide. To know it, Atlas asks Git in every
changed worktree for its status and compares the branches, at most once in ten seconds, whenever
Git's records move. When Work became the first screen of the same page, the comparison went on there,
though Work has no such tab and shows none of the answer. While agents work the records move all the
time, so it ran every ten seconds.

## What we did

The part that draws the tabs asks for the comparison; Work asks for none
(`src/views/work-status/ui/WorkStatusPage.tsx`).

## What it saved

Percent of one core, all processes of the installed app with the programs it starts, built from main
at `0b21cfb9b3` without and with the change, on an Apple M5 Pro in use by several agents (2026-12-25).
Work stood behind another program's window of the same size:

| | Mean | Highest five seconds |
|---|---|---|
| Before, 80 s | 13.1 | 46.5 |
| After, 50 s | 4.4 | 9.2 |

One run each, minutes apart, so the other agents' work was not the same. Counted apart from that, the
comparison's `git status` alone was 6.2 of the 8.5 that started programs used.

## What we compared it with

A longer interval: it would make the tab late and still work for nobody on Work.

## What it can miss, and when to go back

The first look at the tabs now waits for a comparison. If Work ever says what collides, it asks again.

## Where the idea came from

Naming each program the app started for a minute.

## Commits or pull requests

The pull request that added this file.
