---
title: "Tests that visit every screen open the folder once"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "five sweeps took 155 s of test time and now take 72"
---

# Tests that visit every screen open the folder once

## The problem

A check of contrast, accessibility, focus or width loaded the page again for every screen. The hover
check pointed at the same controls of the side rail on every one of them.

## What we did

`visitInApp` in `tests/e2e/navigate-in-app.ts` moves the open app to the next screen and waits for
the router to be done. The hover check skips a control it already hovered: same tag, same ancestors,
same resting colours. The website's pages are resized through every width from one load.

## What it saved

One page load 370 ms a screen, one move 190 ms, with the same content on every screen. Hover 49 s,
then 31; accessibility 27, then 11; contrast 18, then 7; widths 53, then 20; focus 8, then 2. One
run before and the mean of three after, on a busy machine (2026-12-19). Eight planted faults: the
new versions caught every one the old ones did.

On the way we found four specs that read the website's pages in the app's folder, which answers "not
found". They proved nothing; `tests/e2e/site/website-page-fit.spec.ts` now reads the real pages. A
check for sideways scrolling could not fail either, and now can.

## What we compared it with

A page that shows each named state of a panel, refused; [the techniques
page](../../engineering/verification-techniques.md) says why.

## What it can miss, and when to go back

A fault that shows only after a fresh load of one address, and a hover rule that depends on the
screen and touches only a repeated control. Return to a load per screen if one gets through.

## Where the idea came from

Our own measurement.

## Commits or pull requests

Commit `0ee2839fa2`.
