---
title: "A thin sliding line no longer makes a layer as wide as the window"
doc_type: improvement
status: current
area: design-system
date: 2026-12-19
result: "from 25.7 MB to 5.9 MB for one layer"
---

# A thin sliding line no longer makes a layer as wide as the window

## The problem

The line below the selected tab is one pixel, stretched to the width of the tab. The system's
browser engine counted the stretched box as reaching across the whole pane and made the layer that
holds it that wide.

## What we did

The row of tabs got a drawing context of its own, which limits the box to the row. It is one
property in `src/shared/ui/controls/tab-bar.tsx` and draws the same picture.

## What it saved

The layer went from 1664 by 1011 points to 380 by 1011, from 25.7 to 5.9 MB. The app at rest fell
from 382 to 362 MB (2026-12-19, in a copy of the app).

## What we compared it with

No comparison was recorded.

## What it can miss, and when to go back

The same thing in another place. Look at the layers in the inspector when memory grows without a
reason in the code.

## Where the idea came from

Our own look at the layers of the running app.

## Commits or pull requests

Commit `6e67f839a1`.
