---
title: "A rule about the structure is held by a check, and old offenders can only get fewer"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured in time; rules held by a check went from 25 to 44 in one slice, and a later slice added eleven"
---

# A rule about the structure is held by a check, and old offenders can only get fewer

## The problem

The plan for the structure is long, and a rule that stands only in a document is forgotten. Nothing
said which files Atlas writes, who may call whom, or how a new thing is to be named. A rule applied to
all old code at once would have stopped every other change.

## What we did

A test reads the shipped Rust source and holds the rules (`src-tauri/crates/source-rules/tests/`). Code that
broke a rule on the first day is listed by name in `src-tauri/shrinking-lists.toml`. A new offender
fails the check. So does a listed one that is gone, until its line is removed.

`src-tauri/app-files.toml` lists every file Atlas writes, with its owner and what an older Atlas does
with a newer one.

## What it saved

Rules held by a check went from 25 to 44 with one slice, and a later one added eleven. Of the files Atlas
writes, 38 had no answer for a newer version when the list began. On 2026-12-24 seven were left.

## What we compared it with

Counting offenders. A count hides a new one behind an old one that went. Names do not.

## What it can miss, and when to go back

Each list was wrong at first. The types written by hand were 348, then 400 after the review: they had
been found by a file's name and not by what crosses to Rust. The locks were 52, then 72, of which 19 had
always been there.

A list says what is there. It does not say what it means: the list of links between modules held
[a knot nobody noticed](../ways-of-working/a-plan-is-read-against-the-code.md).

Since that review a new check needs a real fault first.

## Where the idea came from

Lists that only shrink are a common practice.

## Commits or pull requests

Pull requests #4903 (`536951a531`, `d6ed3d0efe`), #5010 (`a3bc4fa485`), #5029 (`13ab6a9f8d`) and #5056
(`e5b5371f39`), which contains the closed #5032 and was not merged when this was written. Slices S04 and
S05e.
