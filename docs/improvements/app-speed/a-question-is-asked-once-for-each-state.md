---
title: "Screens ask a question once for each state of the folder"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "not measured as a whole; a new map layout had waited up to 19 ms behind other questions"
---

# Screens ask a question once for each state of the folder

## The problem

After each save, several screens asked Rust the same question, and some asked for parts nobody had
open. All answers were worked out while the folder was locked, so the new map had to wait for them.

## What we did

Screens share one answer for one state of the folder, in
`src/features/vault-ontology/model/use-folder-answer.ts`. A closed panel asks nothing. On the Rust
side, a question takes only references while the folder is locked and is answered afterwards on
other threads.

## What it saved

At 20,000 notes, the layout of the new map could wait up to 19 ms before (2026-12-18). The wait
after was not written down. A browser test counts the questions of one save.

## What we compared it with

One question for each screen, the state before. No other way was recorded.

## What it can miss, and when to go back

A panel opened for the first time after a save shows its last answer, or fills a moment later. That
is a visible change, and the specification names it.

## Where the idea came from

Our own count of the questions after one save.

## Commits or pull requests

Commits `60b2569a79` and `82e78a8a08`.
