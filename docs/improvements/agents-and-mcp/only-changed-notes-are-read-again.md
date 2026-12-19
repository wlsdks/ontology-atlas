---
title: "The agents' server reads only the notes that changed"
doc_type: improvement
status: current
area: mcp
date: 2026-11-19
result: "not measured after; a second question had cost 2.6 to 3.6 s of processor time at 50,000 notes"
---

# The agents' server reads only the notes that changed

## The problem

Every question made the server read, parse and hash every note again, whatever had changed. At
50,000 notes a second question cost 2.6 to 3.6 s of processor time.

## What we did

The server keeps one parsed copy of each note. For each question it asks the system once for the
size, times and identity of every file and reads only those that differ. A file changed within 2 s
before it was read is compared byte by byte again, because a second change can carry the same time.
Writing is not affected: each write still reads the file and compares it first. Today this is
`src-tauri/crates/vault-document/src/document_cache.rs`.

## What it saved

The commit gives the cost before and not after. A test counts instead: the first question reads
every file and none after it opens one again.

## What we compared it with

Being told about changes by a watcher, refused: an edit made between two questions by an editor, by
Git or by the app has to be seen at the next question.

## What it can miss, and when to go back

A file whose size and times stay the same although its content changed. See the file about change
times.

## Where the idea came from

The rule for recent files is the one Git uses ([racy Git](https://git-scm.com/docs/racy-git)).

## Commits or pull requests

Commit `fee5d333c2`.
