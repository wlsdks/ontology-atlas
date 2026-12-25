---
title: "Programs that only help on this computer skip the shipping link"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "a helper program after a one-line edit went from 301 s to 9 s"
---

# Programs that only help on this computer skip the shipping link

## The problem

Two Rust programs help the work without being shipped from here: `site-data`, which answers the map's
layout for the tests, and the MCP server an agent starts from a checkout. Both were built with the
settings of the shipped app, which link the whole program as one unit. A one-line edit cost minutes,
and the builds stood in the machine-wide queue that all sessions share.

Every Rust test and lint of the app also built the MCP server first, only because Tauri stops when
the file is missing. No test and no lint starts that file.

## What we did

- A build of the app puts an empty file where the MCP server is missing, as CI already did. Packaging
  the app looks at the file when it copies it and refuses an empty one.
- `site-data` and `pnpm mcp:build-local` build in a Cargo profile of their own, `local`: optimised, but
  without link-time optimisation, with sixteen units and incremental compilation. The Git hooks use
  the local command.
- The local MCP server lies in a folder of its own. The app is packaged from another one, so no local
  build can reach a program that ships.

Since 2026-12-26 `site-data` is built [as the tests are](site-data-is-built-as-the-tests-are.md), and `local`
builds it only in one job of CI.

## What it saved

One Apple computer with 18 cores, load 30 to 80 from other work (2026-12-22).

| Program and case | Before | After |
|---|---|---|
| `site-data`, after a one-line edit, twice | 301 s and 321 s | 9 s and 4 s |
| `site-data`, processor time of the same | 209 s and 213 s | 5 s and 5 s |
| `site-data`, from nothing | 124 s | 109 s |
| MCP server, after a one-line edit, twice | not measured again | 27 s and 21 s, 9 s and 8 s of processor time |
| MCP server before a Rust test or lint | a shipping build | none |

The local MCP server answers as fast and holds as much memory as the shipping one: on 5,000 files, two
runs each, first calls took 370 to 400 ms against 380 ms, and memory was 38 to 40 MB against 39 to
40 MB.

## What we compared it with

The profile without optimisation. It built `site-data` in 13 s and 5 s after an edit, no faster. The
968 map tests, which start the program many times, used 138 s and 143 s of processor time with the
shipping build, 147 s and 148 s with the new one and 152 s and 161 s without optimisation.

A mark inside the local server that the app's build refuses, in one shared place. A review found that
the Windows linker drops the mark, and that a background build could replace the file after it was
checked. Two places need neither the mark nor the check.

## What it can miss, and when to go back

A fault that only the shipping link causes shows first in the checks of the packaged app. Go back if
the shipping profile links in seconds.

## Where the idea came from

Asking, for each step of a slow run, what reads its result. CI already used the empty file.

## Commits or pull requests

Commit `0ab56e895f` and the one that adds this file.
