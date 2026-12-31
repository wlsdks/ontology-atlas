---
title: "On a phone the receipt comes out as evenly as the finger pulls"
doc_type: improvement
status: current
area: release
date: 2027-01-01
result: "the slip stood still in 75 of 217 steps of a steady finger, now in none"
---

# On a phone the receipt comes out as evenly as the finger pulls

## The problem

On `/download` a finger pulls a receipt out of its machine. The owner felt it stutter. Shown: no
frames were missing. The finger drove the clock of a printer that pushes a line and waits, so a
steady finger met seven stops, each followed by a jump, and its first 124 px moved nothing. The
light was over long before its share of the way was. As the slip left the machine it was drawn anew
at once, which held one frame for 50 ms.

## What we did

The finger now sets how much paper is out, not what time it is (`msAt` in `receipt/printing.ts`).
The slip's own picture is made while the page rests (`ui/phone/use-story.ts`). Rows of the slip that
look alike are drawn as one band (`receipt/bent-sheet.ts`). On `/overview` a finger that lies still
on the glass keeps hold of the cards (`ui/phone/follow-scroll.ts`).

## What it saved

Steps of 4 px on a page 659 px high, computed: 75 of 217 without movement before, 0 after. In the
iPhone 17 simulator's Safari, on an Apple Silicon Mac, two runs each on the same day: the longest
frame of the flight 47 and 52 ms before, 23 and 25 ms after; pictures drawn a frame while printing
589 at most before, 73 after; processor time of the drawing process 1.42 and 1.45 s before, 0.90 and
0.92 s after, in 10.5 s. The page's own process took about as long as before (0.95 and 1.01 s). One
frame of 38 to 46 ms while the slip prints stayed in both runs after, and in one of two before.

## What we compared it with

Only making the drawing cheaper. It would have left the stops, which every phone shows.

## What it can miss, and when to go back

It was not tried on a real iPhone or Android phone, whose processors are slower than the Mac's. The
bands assume that the slip bends little at its foot; a slip that bends there needs shorter ones.

## Where the idea came from

Our own measurements.

## Commits or pull requests

The figures stand in the pull request of `feat/download-smoother-on-phones`.
