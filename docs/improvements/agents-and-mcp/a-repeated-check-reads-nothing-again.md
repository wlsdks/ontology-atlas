---
title: "A check asked twice does its work once"
doc_type: improvement
status: current
area: mcp
date: 2026-12-14
result: "50,000 notes: from 1,150 ms of processor time to about 350 for a repeated check"
---

# A check asked twice does its work once

## The problem

Agents check the whole map after each group of writes. The check read every note's text and looked
at every file a note names, even when nothing had changed since the last time.

## What we did

The server keeps the results as long as everything they came from is the same: the notes, the
survey, the files that were asked for. Git is still asked each time. Wiki pages are kept page by
page. One slow place was plain: each named path was compared with all paths seen before; a set
beside the list now answers that. The code is in
`src-tauri/crates/mcp-server/src/tools/kept_checks.rs`.

## What it saved

Processor time of a repeated call at 50,000 notes: the whole check about 1,150 ms, then about 350;
the wiki check 576 ms, then 105 (2026-12-13 and 14). The question who names a note went from about
210 to about 75 ms.

## What we compared it with

No other way was recorded. The answers were compared with the old program's, byte for byte.

## What it can miss, and when to go back

A cause that is missing from the list of what a result came from; the answer would then be old.
Tests count the work of each call, and they compare a kept answer with a fresh server's.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commits `dad3b39c65`, `e2392f2efd`, `79d9a15d8b` and `7f44accc05`.
