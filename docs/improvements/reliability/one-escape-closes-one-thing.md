---
title: "One press of Escape closes one thing"
doc_type: improvement
status: current
area: design-system
date: 2026-12-19
result: "one shared rule in place of 35 separate listeners; eight places that closed too much are fixed"
---

# One press of Escape closes one thing

## The problem

Escape closes what a person just opened. In eight places one press also took away what was behind
it: the wiki page being read, the concept chosen on the map, or all of Settings. Earlier fixes went
place by place and the same defect came back in another place.

## What we did

35 places each listened for the key on the whole window. All of them hear every press, whatever the
first one did with it, and the order is the order in which they began to listen. Now one module
listens. What opens over a screen registers while it is open, and the one opened last answers. The
screen itself answers only when nothing is open. The keyboard goes back to the button that opened
the thing. It is in `src/shared/lib/overlays/escape-layers.ts`. A test,
`escape-listeners.contract.test.ts`, refuses a second listener.

## What it saved

Twelve tests written before the change failed for the claimed reason and pass now. They cover all
eight places. Nine browser tests on the built app pass too, and all nine fail when every listener
hears the press again. The test that refuses a listener finds all 35 in the old source and none in the new one
(2026-12-19).

## What we compared it with

Eight more small fixes, each marking the key as used: every later listener must then remember to
look at the mark. The browser's own `popover` and `dialog` elements close in order by themselves but
know nothing of a chosen concept or an open page; we judged this by reading and did not try it.

## What it can miss, and when to go back

A handler on one element, such as a list that folds, is not refused; it must stop the press itself.
A helper in another file is seen only when its name says "escape".

## Where the idea came from

Our own study of eight reported places. No outside source and no new package.

## Commits or pull requests

Commits `b525f3b33e`, `bc290dfdce` and `4b1af1f59c`.
