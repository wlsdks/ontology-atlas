---
title: "One more file of a folder is read with a few lines"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "one more such read names 8 files in 13 lines by hand, and it was 17 files in 26; its own file went from 76 lines to 11"
---

# One more file of a folder is read with a few lines

## The problem

[Three reads](the-run-history-is-read-in-rust.md) had just moved to Rust, and each had copied the same
things: why a folder may be refused, a time limit, a sentence in four languages. A small feature often
reads one file, so each would have paid that again. The page still read three more files
itself: the saved concept sets, the saved analyses, and the log of what agents wrote.

## What we did

What every such read shares is said once (`src-tauri/crates/granted-vault/src/record_reads.rs`). A new one gives its
file's name, its largest size and how to read it. The three files moved onto it. For two of them the
reader that answers agents was already in Rust, so the page's copy went and both now ask the same one.

## What it saved

Counted on the read of the last map check, without its parser: 17 files and 26 lines by hand before, 8
and 13 after. Its own file has 11 lines and had 76. One sentence in each language serves all, where each
read had its own.

The four commits together are not smaller: 2,663 lines came and 2,247 went, tests included.

## What we compared it with

Leaving the copies until there were more. The shape was wrong after three, and each new one made the
change larger.

## What it can miss, and when to go back

A shared sentence can hide the reason. The first version blamed the size of a file when the time was up
or the folder was not allowed. The reason now reaches the screen.

While this was built, `main` took one member, the folder's path, out of the lines of the agents' log. Our
reader demanded it, so every new line would have read as damaged. Both forms are read now.

The page still read three files itself. [One](the-connected-tools-are-read-and-changed-in-one-place.md) has
moved since, and slice S19 takes the other two. A saved analysis with half an emoji is
refused, where the page used to read it; no program of ours writes one.

## Where the idea came from

What did not fit when the first three reads were built.

## Commits or pull requests

In pull request #5112, not merged yet when this was written: `4cb9a2f4fc`, `de72ef8c47`, `cf0bbf12dc`, `49c4b10bb5`, `294e23ea0d`; `main`'s change is `7de6d5861e`,
met in `9009248ed0`. Figures: the S28 spec, "Revisions", and the commits. Slice S28g.
