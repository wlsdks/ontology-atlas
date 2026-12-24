---
title: "A map grown by many saves keeps the size it opens at"
doc_type: improvement
status: current
area: map
date: 2026-12-24
result: "50 domains of six written one save at a time: from 96 million world units across to 3,594, where opening gives 9,055"
---

# A map grown by many saves keeps the size it opens at

## The problem

While the map is open, a save moves nothing and only what is new looks for room. A folder written one
concept at a time spread out until its domains were specks: 40 domains grew to nine times the size
the same folder opens at, and 50 to ten thousand times.

## What we did

Names keep their size on screen, so on a map that shows small a name covers more of the map. Each save
kept room for its names at the scale the map showed. New domains then stood far out, the map showed
smaller, and the next save kept more. The room now comes from what the folder holds and the window
(`src-tauri/crates/map-layout/src/projects/reserve.rs`). A new domain also takes the clear place
nearest its project's mark. It took the one nearest any domain, which made a line (`held.rs`).

## What it saved

Longest side in world units, one concept a save, window 1100 by 780, one run each, since the layout
gives the same answer every time (2026-12-24).

| Folder | Before | After | Opened |
|---|---|---|---|
| 40 domains of four, domain by domain | 18,195 | 4,030 | 6,181 |
| 40 domains of four, domains first | 53,146 | 3,115 | 6,181 |
| 50 domains of six, domains first | 96,369,327 | 3,594 | 9,055 |
| Two projects of 20 by four, domains first | 3,961,987 | 3,205 | 4,768 |

In the app's own page with the chat open, 40 domains of four came to 5,021 units where the old layout
gave 31,189 and opening gives 8,526; none of 195 saves moved a concept.

In a folder of 60 projects, a new capability stood 1,566 units from its domain, now 204 (medians of
30 saves), and 21 of those 30 saves set a domain out again, now none.

## What we compared it with

Room at one fixed scale fits either a small folder or a large one. The new order without the new room
still grew 120 domains to 63 times. More room for names showed no more of them, only a wider map.

## What it can miss, and when to go back

A grown map is packed closer than an opened one. From about 30 domains, or 20 in a small window
with the chat open, domains placed early overlap some of their own capabilities in the overview. More room from the
first save on did not change that.

## Where the idea came from

Our own measurements, after a review found the growth.

## Commits or pull requests

The commit that adds this file.
