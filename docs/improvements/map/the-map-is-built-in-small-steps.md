---
title: "Opening a large folder no longer freezes the page"
doc_type: improvement
status: current
area: map
date: 2026-11-20
result: "20,000 pages: the longest freeze went from 6.7 s to 274 ms"
---

# Opening a large folder no longer freezes the page

## The problem

Opening a folder where every page is a concept froze the page in one piece of work: 6.7 s at 20,000
pages and 19.3 s at 50,000. Nothing answered meanwhile. Two earlier causes were worse still:
ordering the domains in a ring compared every pair for every move and took 56 and then 97 s at
50,000.

## What we did

Building the map became a list of small steps, run for at most 8 ms at a time, with drawing in
between. The old map stays on screen until the new one is complete. An unfinished layout is kept and
continued, because a folder being read sends news once a second and starting again would never end.
For the ring, a move is now priced only from the pairs it touches.

## What it saved

Longest piece of work at 20,000 pages 6,700 ms, then 274 ms; at 50,000 pages 19,263 ms, then 740 ms.
The time until everything was loaded hardly changed: 26.7 s both times at 20,000.

## What we compared it with

No comparison was recorded. A faster layout came later and shortened the rest as well.

## What it can miss, and when to go back

Small steps make a wait bearable, not shorter. The layout itself has since moved to Rust; the steps
in `run-steps-sliced.ts` still build what is drawn.

## Where the idea came from

Cooperative scheduling, a common technique.

## Commits or pull requests

Commits `2e9e68042a` and `32a67456a9`.
