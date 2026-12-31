---
title: "A screen stands until the next one has drawn"
doc_type: improvement
status: current
area: app-shell
date: 2026-12-31
result: "No bare moment on the way to the map, where 40 to 250 ms of empty ground stood between two screens"
---

# A screen stands until the next one has drawn

## The problem

Each change of screen faded the page out, changed the route while the page was bare and faded the next one
in. On the way to the map a cover came first, for 180 ms, before the map's own work began. A person saw
the app go dark at every press, and read that as slow.

## What we did

The screen on show stays whole until the next one can be drawn. The map needs time after it took the pane,
so the elements React lets go of are laid over it as they stood, and fade once its first frame is there
(`src/shared/lib/navigation/kept-screen.ts`, `src/app/providers/MapNavigationOverlay.tsx`). No picture of
the page is made and nothing is drawn twice.

## What it saved

Every drawn frame between the press and the map, in the built app on the owner's Mac while other work ran.
The first change alone still left the map's ground bare for 40 to 55 ms on a warm app and up to about 250 ms
on a first visit. With the old screen laid over it, thirteen ways to the map from five screens had none: the old
screen stood for 160 to 220 ms after the map had the pane, its fade included.

## What we compared it with

A view transition: WebKit keeps its picture until the page goes. A fade of the old screen into the map's
ground: still a bare moment, only softer.

## What it can miss, and when to go back

An element put back into the page starts its entrance again, so those are ended at once; a kind of entrance
that `getAnimations` does not list would show as a flicker. After 0.9 s without a map the waiting scene covers
the old screen. Go back if people press a tile twice because nothing seems to happen.

## Where the idea came from

The owner's choice among three drawings of the wait, 2026-12-31. No tool or outside source.

## Commits or pull requests

`eda468466a`, `5afc497502` and `dafe7098d2`, whose bodies hold the reasons; the figures were read for this
file.
