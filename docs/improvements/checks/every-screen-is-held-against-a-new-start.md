---
title: "Comparing every screen with the app started anew was dropped"
doc_type: improvement
status: historical
area: product
date: 2026-12-19
result: "stopped 1 of 8 past defects for 20 to 58 s a run; found one live defect, then removed"
---

# Comparing every screen with the app started anew was dropped

## The problem

A screen sometimes showed old text after its file had changed, or lost the person's place after they
left and came back. Nine past defects were of this kind.

## What we did

One test opened the whole app in thirteen places, such as a concept, a wiki page and a conversation.
Another program then edited the folder, the person left and returned, or another folder was opened. After
each, the screen had to read the same as the app started anew on the same files.

## What it saved

On its first run it found that a resumed conversation came back empty, which had been so since September.
That is fixed, with a test of its own. Put back one at a time, it stopped 1 of 8 past defects, and none of
the 4 kept aside until it was finished. It took 20 s alone (2026-12-19) and up to 58 s on a busy Mac. That
is too little for a test that runs on every change, so we removed it the same day.

## What we compared it with

A browser test per screen, which also sees sizes and colours but does not run on a pull request. Today
each fixed screen keeps its own small test.

## What it can miss, and when to go back

It compared words only, after everything had settled. A colour, a short flash of old text and everything
the desktop program does behind the screen stayed unseen; those were most of what it missed. Try it again
if screens lose their place often, or if the whole app opens in a test in under a second. The code is in
the first commit below.

## Where the idea came from

A new start is always right about the files, so it can serve as the answer. We used no tool and no
outside text.

## Commits or pull requests

Built in commit `15b402d1c0`; the commit that brought this text removed it.
