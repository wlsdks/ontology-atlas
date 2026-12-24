---
title: "A program that ends between two looks still counts for the one that ran it"
doc_type: improvement
status: current
area: agents
date: 2026-12-22
result: "on a full Mac with 18 cores, the share nobody was named for went from 8.9 cores to between 0.0 and 2.0"
---

# A program that ends between two looks still counts for the one that ran it

## The problem

Monitor says which agent keeps the computer busy. We opened it on a Mac whose 18 cores were all in
use, and it could name an owner for about half: 8.9 cores stood under "macOS and everything else".
It looks at every program once in five seconds. A compiler, a linker or `git` often starts and ends
between two looks, so no look ever saw it.

## What we did

When a program ends and its parent has waited for it, macOS adds its processor time to a count the
parent keeps. The app now reads that count too, from the same answer it already asked for, so there
is no new read. What earlier looks had already given the ended program is taken off first, so no time
counts twice; a program that ended with its parent is taken off the next one up that still runs. The
code is in `src-tauri/crates/machine-facts/src/load/spent.rs`.

## What it saved

Before the change, one look at a full Mac left 8.9 of 18.0 cores without an owner. After it, six
looks five seconds apart, with 17.9 to 18.0 cores in use, left 0.0 to 2.0. The load differed between
the two, since other work was running; a separate measurement of the same seconds found about 5 of
14.5 busy cores in programs still running and most of the rest in the parents' counts.

## What we compared it with

Looking more often. It costs more each time and still misses programs shorter than the gap.

## What it can miss, and when to go back

A program whose parent ended first, or never waited for it, is still under macOS. A program's time
shows when it ends, not while its parent runs unseen between two looks. Go back if macOS stops
keeping the count: a test runs a short program and fails when its time does not arrive.

## Where the idea came from

Using the screen on our own work and asking it why the computer was busy.

## Commits or pull requests

The commit that adds this file.
