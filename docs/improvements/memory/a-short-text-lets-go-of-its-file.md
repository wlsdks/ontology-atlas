---
title: "A short piece of text no longer keeps its whole file in memory"
doc_type: improvement
status: current
area: desktop
date: 2026-09-28
result: "400 files: from 27.10 to 0.79 MB"
---

# A short piece of text no longer keeps its whole file in memory

## The problem

The app read a file and kept only a few short values from it. The memory still held all files. In
Chromium's JavaScript engine a piece cut from a long text can point into the long text, which then
cannot be freed.

## What we did

A value that will be kept is copied into a text of its own before the file is let go.

## What it saved

400 files of 16 KB: 27.10 MB kept before, 0.79 MB after. In a folder of 12,000 notes, 58 MB were
held this way (pull request 2052, September 2026).

## What we compared it with

The same files with texts of 1 KB in place of 16 KB: 2.56 MB before and 0.67 MB after. The amount
kept no longer follows the size of the file.

## What it can miss, and when to go back

The engine decides when a piece points into the long text, and that can change. The copy costs a
little time. The reading has since moved to Rust, so this code is gone; the property of the engine
remains.

## Where the idea came from

A known property of V8, the JavaScript engine of Chromium.

## Commits or pull requests

Pull request 2052.
