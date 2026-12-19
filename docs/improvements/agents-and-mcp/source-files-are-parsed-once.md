---
title: "Reading one function from the source parses each file once"
doc_type: improvement
status: current
area: mcp
date: 2026-11-28
result: "from 3.1 to 6.5 s to 0.7 to 1.1 s on this repository"
---

# Reading one function from the source parses each file once

## The problem

To show an agent one function, the server first made its overview of the whole repository and then
parsed every source file a second time, one after another. Earlier, one very long line had blocked
such a read for 8.8 s.

## What we did

The overview already knows every declaration, so the function is found in its result. Files are read
in order, parsed on up to eight threads and put back in that order, so the answer is the same each
time. Of a very long line only the beginning is examined.

## What it saved

One read of a function took 3.1 to 6.5 s before and 0.7 to 1.1 s after, on this repository
(2026-11-28). Parsing had been 2.9 s of the overview; the whole overview then took 0.9 s.

## What we compared it with

The JavaScript server at that time: 1.9 s for the first read and 0.55 s for the next.

## What it can miss, and when to go back

The overview is now the lower limit of every read. For Ruby and C# there is no parsed form in the
overview, so those files are scanned separately.

## Where the idea came from

[Tree-sitter](https://github.com/tree-sitter/tree-sitter), MIT, parses the files.

## Commits or pull requests

Commits `00e96daaf8`, `224cc9bf37` and, for the long line, `404bd19668`.
