---
title: "The server that agents ask was rewritten in Rust"
doc_type: improvement
status: current
area: mcp
date: 2026-11-28
result: "the program went from 62.2 to 17.8 MiB; every session holds its own copy"
---

# The server that agents ask was rewritten in Rust

## The problem

Agents ask a small server about the project's map. It was JavaScript, shipped together with a whole
JavaScript engine: a program of 62.2 MiB. Each agent session starts its own. One start needed 132 ms
and 51.6 MB, and checking our own folder of 98 notes took 3,972 ms and 343 MB.

## What we did

We wrote it again in Rust, in `src-tauri/crates/mcp-server`, with the crates the app uses. Before
switching, a program asked both servers the same 364 questions and compared the answers. Every
difference had to be declared with a reason.

## What it saved

The program is 17.8 MiB and is held under 20 MiB by a check. The 364 cases ended with no undeclared
difference. The server's memory at rest on 50,000 notes is in the file about what it keeps.

## What we compared it with

The shipped JavaScript server, whose figures above became the bar: the specification asked each
measured value to be no worse.

## What it can miss, and when to go back

A question that none of the cases asks could be answered differently. The old server is gone, so the
recorded answers are the reference now.

## Where the idea came from

Our own specification; comparing an old and a new program on the same input is often called
differential testing.

## Commits or pull requests

Commits `1d721347a9` and `6da4ebbaf2`; `docs/specs/2026-11-27-mcp-server-in-rust.md`.
