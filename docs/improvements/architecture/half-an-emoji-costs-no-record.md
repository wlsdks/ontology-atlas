---
title: "Half an emoji no longer costs a whole record"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; a run whose text was cut inside an emoji stays in the history, with its Undo"
---

# Half an emoji no longer costs a whole record

## The problem

The move of [the run history](the-run-history-is-read-in-rust.md) to Rust would have made it worse, and
its tests did not show it. The page shortens long texts. JavaScript counts an emoji as two units, so a
cut can leave half of one. JavaScript writes that half to a file and reads it back. The Rust library for
these files refuses the whole line.

So one cut emoji would have taken a run out of the history, and its Undo with it. In the file that says
an agent is at work, it would have hidden the agent. A review found it before the change left its branch.

## What we did

The reader puts the usual sign for an unreadable character in place of the half, so files already
written can be read again. That stands in one small crate, `src-tauri/crates/whole-characters`. The page
now cuts only between whole characters.

## What it saved

Not measured. Two copies of the same repair are gone: the server that agents ask and the part that reads
[an agent's lines](the-agents-lines-have-types-in-rust.md) each had one. The fault had thus been met
twice, and mended where it was met. That server also read the sign of a working agent, without the
repair.

## What we compared it with

Mending only the page's cut. Files already written would stay unreadable, and other programs write such
halves too.

## What it can miss, and when to go back

Two more readers lost such a record: the one for Claude Code's session files, when its steps are read,
and the one in Harness › Improve. They are repaired since. Looking for halves in every line first cost 11
to 13% of the reading, on 200 MiB, so there a line is mended only after it was refused.

A new reader of a file that JavaScript wrote has to use the crate, and no check asks for it.

## Where the idea came from

A sign for an unreadable character is part of the Unicode standard.

## Commits or pull requests

`07b06da822` and `2b786d9a00`, on a branch and not on `main` when this was written. Slice S28f.
