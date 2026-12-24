---
title: "A text leaves for a model only with its line in the log"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "63 names were taken from inside the module, now none (43 at its top); sending a body without its line no longer compiles elsewhere"
---

# A text leaves for a model only with its line in the log

## The problem

Atlas promises to write down every text it sends to a language model. The part of the app that sends,
`llm`, was open to all others. Any of them could send any text to any address without a line in the log.
A test in another part did. Only habit kept the app itself from it.

## What we did

`llm` now has one front door, as [Git has](the-app-asks-git-in-one-place.md): its top file names what
others may ask, and the rest is private. Another part can send a text only through a function that takes
the line already written for it. It refuses another host and other bytes than the line names. The one
other way out has no room for a text. A structure rule, T24, refuses the web library by name everywhere
else.

## What it saved

Others used 64 names, 63 of them from inside. The top has 43, three of those for tests. No time was
measured: this is about what can no longer happen.

## What we compared it with

A rule in words, which is what we had.

## What it can miss, and when to go back

Our first check had a fault of its own. It read the host from the address as text, and the sending part
read the address again in its own way. The two could disagree, so the log could name one host and the
text go to another. The address is now read once, and what was checked is what is used.

A refused request was first listed as failed, with characters it never sent. Then it was still counted in
the total. It now reads "Not sent" and is not counted.

Some things still rest on the caller: the path and headers of a request, which the line does not name, and
the folder the line is written to. Asking a program on this computer only for its models writes no line.
The third large module, `vault`, [followed](a-read-of-a-folder-starts-from-its-permission.md).

## Where the idea came from

Our own design, slice S33. The open door was found while closing it.

## Commits or pull requests

In pull request #5112, not merged yet when this was written: `13ece47357`, `8d2f480e28`, `fb3f51e03d`, `a0ee519f32`, `7e8aba9854`. Figures:
`docs/architecture/migration.md`, "Revisions". Slice S33, part 2.
