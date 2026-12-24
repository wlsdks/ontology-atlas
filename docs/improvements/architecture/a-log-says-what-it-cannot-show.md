---
title: "A log says how many lines it could not show"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "100 MB of log: 114 ms and 260 KiB in one pass; lines of a newer Atlas are counted, not dropped"
---

# A log says how many lines it could not show

## The problem

Atlas keeps a log of every request it sends to a language model, and Settings lists the last ones. It is
how a person checks what left the computer. A line that a newer Atlas wrote, or a damaged one, was left
out without a word. A log with only such lines read "Nothing sent yet".

## What we did

Rust now reads the whole log in one pass, keeps the last rows, and counts the lines it cannot read
(`src-tauri/crates/vault-records`). Settings says how many a newer Atlas wrote and how many are damaged.
If the time runs out there is no count, since the count of a part looks like the count of the whole.

The agents' activity log is read the same way. Its number reaches the page, and no screen shows it yet.

## What it saved

A generated log of 100 MB, about 236,000 requests; median of 7 runs, files already in memory, on a busy
Mac:

| Way | Time | Memory |
|---|---|---|
| One pass | 114 ms | 260 KiB |
| Whole file held | 115 ms | 100 MiB |
| In pieces, as before | 181 ms on the page and 6.5 ms in Rust | not measured |

Five commands of the old way are gone.

## What we compared it with

Reading only the end takes 0.08 ms, and cannot count.

## What it can miss, and when to go back

The first version could say "0 transfers recorded" above a transfer whose first line was missing. The
writer had an older fault: it cut a request's line off to write it again with its end, and a crash in
between lost the request. The end now has [a line of its own](a-request-and-its-end-are-two-lines.md).

A reading from a cold disk was not measured. If 10 MB take over a second in the installed app, the count
needs an index.

## Where the idea came from

Our own design, slices S28c and S28d.

## Commits or pull requests

Pull request #5056, which contains the closed #5032 and was not merged when this was written:
`59f77015f8`, `110ddf88ab`, `f60900695d`, `6be2d3d88a`, `f2951107f1`. Figures: the S28 spec of 2026-12-24.
