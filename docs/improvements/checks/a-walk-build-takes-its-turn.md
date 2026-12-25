---
title: "The build for a walk takes its turn"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "an app build that used up to 2.8 cores beside two heavy steps now waits for a place"
---

# The build for a walk takes its turn

## The problem

`pnpm walk -- build` builds a hidden copy of the macOS app, which an agent then uses as a person would. Other
heavy steps [take turns](heavy-steps-share-the-cores.md), two at a time. This build did not, so it was a
third one. In two samples on 2026-12-25 its compiler used 0.75 and 2.8 cores of an 18-core Mac, and other sessions
ran browser tests and unit tests at the same time.

## What we did

The build starts itself again in a heavy slot. While it waits it says who holds the places, and
`pnpm heavy:who` lists it. It gets the same share of the cores as the others and a lower priority than the
person's own programs. A caller that already holds a place does not wait again.

## What it saved

No work: the same code is compiled. The peak is lower when several sessions build at once. The build itself can
take longer, by its wait and by its smaller share. That was not measured.

## What we compared it with

Taking a place for each step of the build. The place would go to another session between two steps, and one
build could wait four times.

## What it can miss, and when to go back

A place is held for the whole build, also while packages are installed. If walks wait long, measure the parts and hold
the place for the compiler alone.

## Where the idea came from

The same look at a busy computer that found
[the programs of killed tests](a-test-takes-its-programs-with-it.md).

## Commits or pull requests

The pull request that adds this file.
