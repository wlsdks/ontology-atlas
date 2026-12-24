---
title: "A save that touches many projects asks a grid what is near"
doc_type: improvement
status: current
area: map
date: 2026-12-24
result: "a new domain in each of 200 projects: from 2,315 to 255 ms"
---

# A save that touches many projects asks a grid what is near

## The problem

When a save adds a domain to a project on the open map, nothing already shown may move, so the new
domain looks for the nearest free place. It tried 1,600 places round its project. For each of them it
read every box and every mark of every other project, and it made that list again for each project.
An agent that wrote one domain into each of 200 projects made the map wait 2.3 seconds.

A new project beside 1,000 others was slow for another reason. It was tried in line with the edge and
the middle of each project there, although projects in rows share most of those lines.

## What we did

What the projects draw is filed once a pass into a grid. A new domain reads only the boxes near its
own project. Its shape is the same at every place it tries, so each box rules out a rectangle of the
1,600 places, and one count over the grid says which are left. Those are tried from the nearest to
the project's mark, and the first free one is taken. Two equal lines are tried once. The code is in
`src-tauri/crates/map-layout/src/projects/` (`held.rs`, `walls.rs`, `arrange.rs`).

## What it saved

Best of several runs on one thread, in a release build (2026-12-24). The computer was busy with other
work during the later runs.

| Save | Before | After |
|---|---|---|
| A domain in each of 100 projects | 623 ms | 90 ms |
| A domain in each of 200 projects | 2,315 ms | 255 ms |
| 20 projects of six domains beside 1,000 small ones | 1,258 ms | 90 ms |

## What we compared it with

The old code's own answers. In 150 made-up folders, each opened and saved twice, and larger regular
ones opened, all 314,649 places were the same to a millionth of a unit.

Filing the boxes once, alone, saved nothing: the map shows many projects small, so names are large
against it and most of the folder is near. Asking the grid for each of the 1,600 places came to 161
and 389 ms.

## What it can miss, and when to go back

Work still grows faster than the number of projects, because most of the map is near when it shows
small. Projects in no rows share no lines, so a new one beside a thousand scattered ones gains less.

## Where the idea came from

The grid is the one names already use ([names look for room in a grid](names-look-for-room-in-a-grid.md)).
Counting rectangles by their corners is the usual two-dimensional difference array.

## Commits or pull requests

The commit that adds this file.
