---
title: "Watching twenty worktrees costs less than the list beside a task"
doc_type: improvement
status: current
area: desktop
date: 2026-12-30
result: "15.9 ms of work a second on the board with 17 agents at work, 34.4 ms on Work's list"
---

# Watching twenty worktrees costs less than the list beside a task

## The problem

The worktree board shows every worktree and agent of a repository at once, and stays open while they
work. A screen that is watched all day may not keep the computer busy: the plain way, a live terminal
or a moving chart for each agent, redraws for every line any of them prints.

## What we did

- The board shows no terminal text. A line has a few words, which change when the agent's work does.
- It reads nothing of its own. It is worked out from what Work already reads, only while it is open.
- An hour of one line is two strokes of one small picture, so twenty lines cost forty shapes. A line
  whose hour stands as it stood is not drawn again (`src/views/work-status/ui/work/board/HourBars.tsx`).
- Ages count whole minutes, so twenty lines do not count seconds.
- Work's list is not drawn while the board is open.

## What it saved

Chromium on the development build, an 18-core Mac, 21 worktrees with 17 agents of the browser test's
sample, 12 s for each, one run, 2026-12-30.

| Open | Main thread, ms a second | Script, ms a second | Memory of the page | Elements |
|---|---|---|---|---|
| Work's list and a task | 34.4 | 25.7 | 39.7 MB | 930 |
| The board | 15.9 | 10.2 | 39.6 MB | 819 |
| The list again | 31.1 | not kept | 41.3 MB | not kept |

## What we do not know

The figures are of the page alone in Chromium with sample data. The installed app with twenty real
agents was not measured, nor was the drawing process. The panel was given more lines after the measure.
