---
title: "The programs of this computer are listed once for every part of a screen"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "one look at Monitor lists the programs once, not three times, and a refused list no longer reads as nobody at work"
---

# The programs of this computer are listed once for every part of a screen

## The problem

Monitor says which agents work. Three parts of it, the board, the sessions and the short digest, each
listed all programs of the computer, at moments of their own. They could disagree on one screen.

When macOS refused the list, the refusal was read as an empty list, and Monitor said that no agent was at
work.

## What we did

The list has one owner (`src-tauri/crates/machine-facts`). It reads once, and everyone who asks within a
second gets the same table. A refused, late or failed read is told as that. The reader rests longer
after each miss, up to a minute, and tries again.

A switch for privacy now begins as "not known yet", and nothing it covers is read until the person's
choice has arrived. Before, it began as on.

## What it saved

Listings for one look at the board: 3 before, 1 after, counted in a test. In an idle minute 57 before, a
sum from the timers, and 33 in a sketch.

Speed was no reason: all the listings together cost about 20 ms of processor time a minute.

## What we compared it with

A task with its own queue. Handing over 800 programs took 33 µs that way and 28 µs with a short lock, so
the queue brought nothing here.

## What it can miss, and when to go back

A test that proved nothing: the first "one listing for each look" passed with the sharing taken out,
because all questions came before the read began. The review then found that a conversation Atlas had just
ended could show as an agent from outside.

Stop and Cleanup still list for themselves, on purpose: they check again before they act.

## Where the idea came from

One owner for each fact is a common practice. The rest is our own.

## Commits or pull requests

Pull request #5029 (`a757382e0e`, `a07a3362ed`, `038c587a5c`, `6558990973`, `1535dd7555`). Figures: the
S05 spec of 2026-12-24. Slices S05b and S05c.
