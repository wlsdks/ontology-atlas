---
title: "Search is told only which names changed"
doc_type: improvement
status: current
area: desktop
date: 2026-12-16
result: "one renamed concept among 20,000: from 12.6 MB to about 530 bytes"
---

# Search is told only which names changed

## The problem

The search box is answered by Rust, which needs the folder's names. One renamed concept made the
page send all names again, and Rust prepare all of them.

## What we did

A list of names can now be made from the one before it. Rows that did not change are shared, and
only new ones are prepared. The old list stays whole for a search still reading it. The page finds
the differences mostly by seeing that a row is the same object, and sends those. It sends everything
when more than an eighth changed or after a refusal. The Rust side is `src-tauri/crates/name-match`.

## What it saved

For one rename, 12.6 MB and 84 ms at 20,000 notes before, about 530 bytes after, at 2,000 as at
20,000 notes. A save that changes no name sends nothing (2026-12-16).

## What we compared it with

Sending the whole list, the state before. No other way was recorded.

## What it can miss, and when to go back

A long chain of small changes could hold more memory than one full list, so the limits are checked
for the result before a change is accepted. Since the folder itself is held in Rust, most changes no
longer start in the page at all.

## Where the idea came from

Our own measurement.

## Commits or pull requests

Commits `b30bce5c61` and `4eb76796d3`.
