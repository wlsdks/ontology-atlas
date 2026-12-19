---
title: "The side rail stays in place while screens change"
doc_type: improvement
status: current
area: desktop
date: 2026-07-19
result: "not measured in time; the rail is no longer rebuilt and no empty frame is shown"
---

# The side rail stays in place while screens change

## The problem

Changing the screen felt like loading the page again, with a short flicker. It was not a page load.
Each of eight screens built its own copy of the side rail, so every change removed the rail and
built it again.

## What we did

The rail moved into the frame around all screens, today `src/app/providers/AppShell.tsx`. Screens
tell the frame when they need something special, for example a hidden rail; it is then hidden and
not removed.

## What it saved

We marked the rail in the page and watched five changes of screen: the mark was lost every time
before and kept every time after, with no empty frame between (2026-07-19). The time was not
measured.

## What we compared it with

Our first suspicion was a full page load. The requests showed that there was none, so a faster load
would not have helped.

## What it can miss, and when to go back

What lives in the frame keeps its state, so a screen that leaves has to take its special wishes
back. One such layout fault appeared at once: a screen that was as wide as the window became too
wide beside the rail.

## Where the idea came from

A common structure for single-page apps.

## Commits or pull requests

Commit `078c9b2629`.
