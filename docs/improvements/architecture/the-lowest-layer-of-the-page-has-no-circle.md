---
title: "Each shared part of the page can be tested and moved alone"
doc_type: improvement
status: current
area: architecture
date: 2026-12-25
result: "seven shared parts of the page in one circle, now none, by moving four small files"
---

# Each shared part of the page can be tested and moved alone

## The problem

The page's lowest layer holds what every screen uses. No file there waited on itself, so no check complained.
But seven of its folders did as groups: the bridge to Rust, Git, failures, the open folder, the state of work and
two more each led back to the first. None could be tested, moved or removed alone.

## What we did

Four links closed the circle, each for the same reason: a small thing stood beside what it calls and not
beside what uses it.

- A question to quit, and an install link, stood beside the bridge to Rust.
- Which system the computer runs stood with the guide for installing Git.
- The switch of the search index stood with the index.

Each moved. A test now refuses the next circle and names its way round
(`tests/contract/architecture/shared-unit-cycles.contract.test.ts`).

## What it saved

From seven folders in a circle to none, counted by that test. Time was not measured.

## What we compared it with

Joining the seven into one would also end the circle, and make the largest shared part larger.

## What it can miss, and when to go back

Links that carry only a type are not counted, since nothing of them runs. The test covers the lowest layer
and no other.

## Where the idea came from

The same was done for the app's Rust side: [no module of the app reaches itself](no-module-of-the-app-reaches-itself.md).

## Commits or pull requests

`ae54ca077d`.
