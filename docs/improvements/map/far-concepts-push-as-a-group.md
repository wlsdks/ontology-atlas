---
title: "Far concepts push each other as a group from 800 concepts on"
doc_type: improvement
status: superseded
area: map
date: 2026-11-29
result: "20,000 concepts in one domain: from 14.4 to 10.3 s"
superseded_by: docs/improvements/map/a-large-map-settles-in-under-a-second.md
---

# Far concepts push each other as a group from 800 concepts on

## The problem

To spread a group of concepts, each one pushes every other one away. The number of pairs grows with
the square of the group. A large domain had its rounds cut short to stay bearable.

## What we did

From 800 concepts on, a far group is treated as one heavy concept (the Barnes-Hut method). Below
that, every pair is still compared.

## What it saved

One domain that holds most concepts: 1,107 ms, then 703 ms at 5,000; 14.4 s, then 10.3 s at 20,000
(2026-11-29, in Node).

## What we compared it with

We measured where the method starts to win: 0.9 times the speed at 512 concepts, 1.4 at 1,000, 4.7
at 5,000 and 15 at 20,000. That is where 800 comes from. Using it always would have made small maps
slower and changed how they look.

## What it can miss, and when to go back

The method was never the largest part: the gain at 20,000 was under a third, since parting
overlapping concepts cost more. The whole layout moved to Rust a few days later, which solved both.

## Where the idea came from

Barnes and Hut, 1986; at that time through a library under MIT.

## Commits or pull requests

Commit `f01a700bb1`.
