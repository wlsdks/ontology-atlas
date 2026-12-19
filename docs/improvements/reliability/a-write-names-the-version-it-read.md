---
title: "A write names the version of the text it was made from"
doc_type: improvement
status: current
area: mcp
date: 2026-12-16
result: "not measured; an edit in the same instant is no longer overwritten unseen"
---

# A write names the version of the text it was made from

## The problem

Two can change one note: a person and an agent. The server compared the time of the file with the
time the agent had seen. Two saves can carry the same time, and some writes compared nothing. A
person's edit could disappear without a word.

## What we did

A read gives the text and a mark made from its content. A write must bring that mark back. If the
note has changed, nothing is written and the answer says so. If a reader got only a part of a long
text, it gets no mark, since it would overwrite what it never saw. A write that would change nothing
writes nothing, so the file's time does not move for others.

## What it saved

Not measured; this is about correctness. Tests make the edit between the read and the write.

## What we compared it with

The file's time alone, the state before.

## What it can miss, and when to go back

A program that writes the file directly and knows nothing of the mark. The check and the write
follow closely, but another program can still write between them.

## Where the idea came from

The `ETag` and `If-Match` of the web work like this ([RFC
9110](https://www.rfc-editor.org/rfc/rfc9110#name-if-match)).

## Commits or pull requests

Commits `f19fe45bb6` and `5645be67bb`; `docs/specs/2026-12-16-mcp-write-revision.md`.
