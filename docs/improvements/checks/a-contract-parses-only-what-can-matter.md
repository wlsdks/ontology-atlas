---
title: "A contract test parses only the files that can matter"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "all 271 contract test files take 62 s of processor time in place of 93"
---

# A contract test parses only the files that can matter

## The problem

Every change runs all contract tests, and ten of the 271 files held 43 % of their stored time. One
processor recording of the whole set showed the same work done for nothing or again:

- Contracts parsed every source file to look for a word most files do not hold.
- Several asked each part of each file up to nine questions, each a lookup among TypeScript's 2,248
  names. In one contract this cost more than the parsing.
- One contract started Vitest four times, one started Node for each of 33 sessions of the MCP program,
  and some twenty listed the same files through Git.

## What we did

- A plain search of the text comes first. Only a file that holds the word is parsed.
- One walker (`tests/helpers/parsed-source.ts`) finds what to ask by the kind of the part.
- One nested Vitest holds all planted worker files. Git is asked once per worker for the same files.
- The first session of the MCP program goes through its launcher, which refuses an old program. Later
  sessions start the program itself.
- Git looks for a screen capture as three plain texts, not as one pattern.

No rule changed. The same faults planted in the old and the new version named the same offenders.

## What it saved

Processor time, one worker, median of three runs in turn, on an 18-core Mac in use (2026-12-25). A
small contract alone takes about 1.7 s, which is Vitest's start.

| Contract | Before | After |
|---|---|---|
| all 271 files | 93.1 s | 61.9 s |
| writes to the open folder | 5.1 s | 1.9 s |
| screen capture | 5.6 s | 2.8 s |
| unread messages | 6.0 s | 3.7 s |
| shared workers | 7.4 s | 5.0 s |
| types that cross to Rust | 8.4 s | 7.6 s |

Several workers share less, so the saving there is smaller. It was not measured, nor was CI.

## What we compared it with

Keeping every parsed file for the next contract: it helps only contracts in the same worker, and holds
every tree in memory until the worker ends. We did not build it. Starting the type check of the page from the 166 files that
talk to Rust: it still loads 3,436 of 3,463.

## What it can miss, and when to go back

A text search that is too narrow hides a fault. A name spelled with escapes, such as `\u0045nter`,
was missed before and still is. A new pattern in one of these contracts needs its word in the search.

## Where the idea came from

A recording of processor use (`node --cpu-prof`).

## Commits or pull requests

The commits that add this file and the six before it.
