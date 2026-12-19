---
title: "A long list builds only the rows that can be seen"
doc_type: improvement
status: current
area: library
date: 2026-09-18
result: "3,000 rows: from 33,000 page elements to 662"
---

# A long list builds only the rows that can be seen

## The problem

The Library's list of 3,000 files made 33,000 elements. Opening it froze the page for 450 ms, and
every later question about its size made the browser lay out all of them again. Scrolling stopped
for 400 ms at times.

## What we did

The list builds the rows that are in view and a few beyond, and leaves empty space of the measured
height for the rest. The scroll bar therefore behaves as before.
`src/shared/lib/list-rows/use-windowed-rows.ts` does this for several lists.

## What it saved

662 elements, and no frame over 17 ms while scrolling, at 3,000 rows (2026-09-18). The list beside
the map went from 6,497 to 711 elements in the same way ten days later.

## What we compared it with

Telling the browser to skip painting rows out of view (`content-visibility`). It changed nothing,
because the number of elements was the cost and not the painting.

## What it can miss, and when to go back

The browser's own search in the page cannot find a row that is not built. Keyboard movement and the
last focused row need care, since a row can disappear while it has the focus.

## Where the idea came from

A common technique, often called windowing; the code is our own, without a library.

## Commits or pull requests

Commit `71a05b95fa`; pull requests 1649 and 2093.
