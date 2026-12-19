---
title: "Heavy checks take turns and share the processor"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "two heavy steps at once, each with half the cores, in place of up to 11 at full size"
---

# Heavy checks take turns and share the processor

## The problem

Several agents work on one Mac. Over three days, 808 of 964 commands of 30 s or more ran beside
another session's, at most 11 at once, and such runs took 20.4 % longer in the median. Every test
runner starts a process per core, so two of them fill the machine twice. Its fans ran, and the
person at the keyboard waited.

## What we did

`scripts/lib/heavy-slots.mjs` lets two heavy steps run at a time. A step that finds no place says
who holds them and waits in the system, without looking again and again. The place is freed by the
system when its program ends or dies. Each step gets half the cores and a lower priority than the
person's own programs. A test run started by hand takes the same share. `pnpm heavy:who` lists the
holders.

## What it saved

Two contract runs at once did 8 to 14 % more work a minute than one after another; three or four did
no more. With half the cores 6,128 tests took 68 and 80 s, with all of them 63 and 39 s, for the
same processor time (2026-12-19, load 23 to 30). So a single run can be slower, and the machine
stays usable.

## What we compared it with

One step at a time, refused because of the 8 to 14 %. A lock that only the MCP build took, which was
the state before.

## What it can miss, and when to go back

A test that fails only when the machine is full. CI runs without the limit.

## Where the idea came from

A counting lock on files, an old technique; the system's own `lockf` holds it.

## Commits or pull requests

Commits `8c5f7d9b19`, `0a0a179084` and `0ad42776f5`;
`docs/specs/2026-12-12-shared-machine-resources.md`.
