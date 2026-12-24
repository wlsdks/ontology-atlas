---
title: "An older Atlas leaves the files of a newer one alone"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; 38 kinds of files had no answer for a newer version, and three are left"
---

# An older Atlas leaves the files of a newer one alone

## The problem

A person can have two versions of Atlas, or go back to an older one. The older one took a file it could
not read for a file that was not there. It then saved an empty one over it, or deleted it. That could
lose the folders a person had allowed, the copies an undo needs, and the history of Harness › Improve.

## What we did

Each file says its format. A higher number means "a newer Atlas wrote this": it is left as it is, and
the person is told. A damaged file is put aside, not deleted. What Atlas can work out again gets a folder
for each format, so two versions keep two.

A second rule turned out to matter more: a read that failed gives nothing to save with. It is held by
types in `confined-files/src/stored_record.rs`. A choice is added to the list on the disk and never
written over it from memory.

## What it saved

Not measured. When Atlas's files were first listed, 38 had no test with a newer version. With
pull request #5056 seven were left, and [three reads](the-run-history-is-read-in-rust.md) later four. With
[the connected tools](the-connected-tools-are-read-and-changed-in-one-place.md) three are left, each waiting
for a named slice.

## What we compared it with

Changing old files to a new format. That is a one-way step, and an older Atlas would then read nothing.

## What it can miss, and when to go back

The first six kinds came from a list made by hand. The list the source then gave had 29 more that
belonged to no slice.

The review of the first six found that settings cut short read as "never asked", so checks the person had
switched off came back on. The next review found the failed read: a file another program held for a
moment was taken for an absent one.

The running app was not tried with a file of a real newer version.

## Where the idea came from

Our own table of what an older version does with each file.

## Commits or pull requests

Pull requests #4888 (`0d4883b337`, `57647db70d`, `c0385c078e`), #4996 (`c82fe6fbee`, `945592d451`,
`94426932d4`) and #5056, the last not merged when this was written. Slices S25 and S29.
