---
title: "Drawing a frame no longer throws away its lists"
doc_type: improvement
status: current
area: map
date: 2026-11-13
result: "3,000 concepts: from 733 KB to about 272 KB of throwaway memory a frame"
---

# Drawing a frame no longer throws away its lists

## The problem

Every drawn frame made new lists of marks, names and boxes and threw them away. JavaScript has to
collect that, and a collection can fall into a movement. With ten times the concepts a frame threw
away four times as much.

## What we did

Marks and lists are kept and filled again in the same order. Two facts about the engine mattered.
Setting a list's length to zero gives its room back, so the next frame has to grow it again; cutting
it once keeps the room. And storing a fraction in an object can create a new object, so numbers are
written only when they change. Later we found that values already at their goal were still being
moved a tiny step every frame; they now stop.

## What it saved

3,000 concepts: 733.1 KB a frame, then about 272; 300 concepts: 177.5, then about 95 (2026-11-13).
Stopping finished values took a still map of 3,000 from 210 to 126 KB (2026-11-30).

## What we compared it with

No comparison was recorded. The test that found the growth kept its limit; raising it would have
hidden the cost.

## What it can miss, and when to go back

A kept list can hold on to the largest frame it ever had; a later fix cuts every list to the frame
it shows (`d52901c439`). Test the ratio between two sizes, not the bytes.

## Where the idea came from

Profiles of V8, the JavaScript engine of Chromium.

## Commits or pull requests

Commits `73135afb21` and `bbb2c91086`; files `flat-graph/frame.ts` and `flat-graph/marks.ts` in
`src/widgets/ontology-map/`.
