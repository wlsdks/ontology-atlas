---
title: "Opening a group of 20,000 documents no longer froze the Library"
doc_type: improvement
status: historical
area: library
date: 2026-11-20
result: "from 54.6 s to 317 ms until the first picture"
---

# Opening a group of 20,000 documents no longer froze the Library

## The problem

The Library once drew its documents as groups of marks. Opening a large group froze the page for
almost a minute. Every name was tested against every mark already placed, and while the picture
moved, all names were placed again in every frame.

## What we did

A name first looks into a coarse picture of what is taken, then into a grid of boxes near it. While
the picture moves, names travel with their marks and are placed again only when it rests. Steps that
provably cannot find a free place are skipped. The results were the same as before, shown by
comparing recorded traces on five example folders.

## What it saved

First picture at 20,000 documents 54.6 s before, 317 ms after; at 2,000 documents 765.7 ms, then
64.5 ms (2026-11-20).

## What we compared it with

The old code as the reference: every picture had to be identical to what it drew.

## What it can miss, and when to go back

Frames at 20,000 documents still took about 67 ms of work while opening, for the marks and not for
the names. The view was replaced one day later by a plain overview of sources, since a list answered
the question better. Ask first whether the picture is needed, then make it fast.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `99df766bc4`, `e98e65a253` and, for the replacement, `cd351399c4`.
