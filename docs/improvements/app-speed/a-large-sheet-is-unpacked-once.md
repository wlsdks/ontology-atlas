---
title: "A quote is looked for in a large spreadsheet in about a second"
doc_type: improvement
status: current
area: library
date: 2026-12-26
result: "a sheet of 100,000 rows took 91.2 s to read and takes 1.2 s"
---

# A quote is looked for in a large spreadsheet in about a second

## The problem

Atlas checks that a sentence quoted from a Word or Excel file stands in that file. It gathered the
file's text in pieces of 1,000 characters, and for every piece it unpacked the file and walked it
from its start. A file twice as long took four times as long.

## What we did

The file is unpacked and walked once, and its whole text is given in that one pass
(`src-tauri/crates/raw-source-text/`, used by
`src-tauri/crates/organization-documents/src/source_text.rs`).

## What it saved

A sheet of 100,000 rows, in a development build, on 2026-12-26: 91.2 s before and 1.2 s after, with
the same text. The number of runs was not written down, and the installed app was not measured.

## What we compared it with

Larger pieces. They make the wait shorter but leave it growing with the square of the file.

## What it can miss, and when to go back

The whole text is held in memory while it is compared. The size limit on a source file bounds it. A
file whose content does not match its own checksum is now reported as damaged, where its text was
used before.

## Where the idea came from

A reading of our own source. No outside code is used.

## Commits or pull requests

Commit `06e4e6b900`.
