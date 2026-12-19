---
title: "The Rust server stores repeated words once and short lists in place"
doc_type: improvement
status: current
area: mcp
date: 2026-11-28
result: "50,000 notes: from 229 MB to 181 to 183 MB after 20 questions"
---

# The Rust server stores repeated words once and short lists in place

## The problem

The first Rust version needed more memory than the JavaScript one was allowed: 229 MB after 20
questions, with a limit of 185. Each note's header was a hash table of its own, with the name of
each field stored again, though all notes use the same dozen names.

## What we did

A header became a short list, and a known field name is a reference to one text inside the program.
Looking along a dozen entries is as fast as a table. Where a name nearly always stands for one note,
that one is stored in place and not in a list. All links of the graph stand in one list with
positions.

## What it saved

All headers together went from 89 to 54 MB. After 20 questions 229 MB before and 181 to 183 MB
after; on a second set of questions 150 MB, then 130 to 132 MB (2026-11-28, three runs after).

## What we compared it with

Asking the system to take freed memory back after each question. It returned none of it.

## What it can miss, and when to go back

We wanted 165 MB and did not reach it. 130 MB of the rest are in use, and the remainder is freed
memory the system's allocator keeps. A file with very many fields gets a table again, so that it
cannot slow the server down.

## Where the idea came from

Our own heap recordings.

## Commits or pull requests

Commits `ebd289cdbf`, `02a2ddf82a` and `cbc20bf6cd`; `docs/specs/2026-11-27-mcp-server-in-rust.md`.
