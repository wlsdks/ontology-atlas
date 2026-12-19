---
title: "The stand-in for the app answers browser tests at once"
doc_type: improvement
status: current
area: process
date: 2026-12-12
result: "576 browser tests went from 1,608 s to 1,315 s"
---

# The stand-in for the app answers browser tests at once

## The problem

Browser tests run without the real Mac app and use a stand-in that answers its questions. Every
answer waited 40 ms, so that a test could see what the screen shows meanwhile. Opening a folder asks
about fourteen questions one after another.

## What we did

The delay is now an option and is 0 unless a spec asks for it by name. The eleven specs whose result
depends on it ask for it.

## What it saved

All 187 spec files that use the stand-in, 576 tests, one run each on a shared machine (2026-12-12):
1,608 s before, 1,315 s after, 18 % less.

## What we compared it with

Keeping the delay for everyone. It was there for a few tests and paid by all.

## What it can miss, and when to go back

A state that shows for a moment is never drawn when answers come at once. Two specs failed at 0 for
reasons of their own, and both were real weaknesses of the test. A spec about a waiting state must
ask for the delay.

## Where the idea came from

Our own count.

## Commits or pull requests

Commit `c169866ae4`.
