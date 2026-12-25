---
title: "An agent reads one function without the server reading the whole repository again"
doc_type: improvement
status: current
area: mcp
date: 2026-12-26
result: "reading one function took 1.17 s and takes 0.18 s; sixteen in one call take 0.20 s"
---

# An agent reads one function without the server reading the whole repository again

## The problem

An agent asks the Atlas server for one function, with the code that calls it. For that, the server
walked the repository, read every file and hashed it, although it had done so for the survey a
moment before. It then read every product file again for each function asked, to find the callers.
It kept texts for that, but in a repository larger than the store each text was gone before it was
needed.

## What we did

The call takes the survey the server keeps, when Git says the files are still the ones it was made
from. It reads the files once for all functions of the call, several at a time
(`src-tauri/crates/source-reads/src/product_index.rs`, `symbol_context.rs`). The store of texts is
gone.

## What it saved

On this repository, in a development build, on 2026-12-26: one function 1.17 s before and 0.18 s
after. Sixteen in one call take 0.20 s; the 6.3 s before is computed from its parts and was not run
whole. The number of runs was not written down.

## What we compared it with

A larger store of texts. It would hold the repository in memory and still read it once for each
function the first time.

## What it can miss, and when to go back

A folder outside Git has no such answer, so there the files are read as before. If callers of a file
changed a moment ago are missing, the question to Git is the first place to look.

## Where the idea came from

A reading of the server's own source. No tool or outside code is used.

## Commits or pull requests

Commit `008f93f2ae`.
