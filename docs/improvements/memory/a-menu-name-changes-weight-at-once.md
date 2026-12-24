---
title: "A menu name changes weight at once"
doc_type: improvement
status: current
area: desktop
date: 2026-12-25
result: "64 changes of screen: 26 MB less in the page, and 17% less processor time in the page and the drawing process"
---

# A menu name changes weight at once

## The problem

The page grew with every change of screen. Counting its objects before and after 24 changes showed 937
new fonts and 23,599 font look-ups, though no text had a new size. In the menu at the left, the name of
the chosen screen went from regular to bold through a transition of `font-weight`. Every frame of it had
a weight of its own, so WebKit made a font for each, looked through all 92 parts of Pretendard for it,
and kept it.

## What we did

The name changes weight at once; only its colour fades (`AppNavRail.tsx`). It was the only transition of
`font-weight` in the app.

## What it saved

The same build of the hidden test app, the transition switched on and off by a style, three fresh
starts each, 64 changes of screen (2026-12-25):

| Mean of three | With the transition | Without |
|---|---|---|
| Page, memory | 388 MB | 362 MB |
| Page, processor time | 14.7 s | 12.6 s |
| Drawing process, processor time | 9.3 s | 7.5 s |

## What we compared it with

Nothing else was tried.

## What it can miss, and when to go back

WebKit keeps a limited number of fonts, so the growth stopped by itself after some hundred changes. A
transition of `font-size` or `font-variation-settings` would cost the same; none exists today.

## Where the idea came from

The macOS tool `heap`, run before and after the same twelve round trips.

## Commits or pull requests

The commit that adds this file.
