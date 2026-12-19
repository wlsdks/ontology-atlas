---
title: "A strangely written text can no longer stall the survey"
doc_type: improvement
status: historical
area: mcp
date: 2026-11-19
result: "one page of 117 KB went from 4 s to under 16 ms"
---

# A strangely written text can no longer stall the survey

## The problem

The survey of a repository reads Markdown files that strangers wrote. Some texts make a parser do
work that grows much faster than the text: many opened and never closed brackets, or quotes in
quotes. A page of 117 KB took 4 s, and one of 256 KiB over half a minute.

## What we did

We changed to another parser, which read those pages quickly. It had one weak place of its own,
quotes followed by a long line, where it took 56 s. We made it look only a short way ahead first,
and further only if needed.

## What it saved

The page of 117 KB took 4 s before; each kind of bad page took under 16 ms after. Ordinary pages
were read about four times faster (2026-11-19). The time of the quotes page after the last change is
not written down.

## What we compared it with

The parser before, in the same tests. For the change to the quotes, 20,000 generated texts were read
with and without it and gave the same result. A wrong version of it was caught 955 times in 3,000.

## What it can miss, and when to go back

The JavaScript server and this parser are gone since the server was written in Rust. The habit
stays: try texts that are made to be bad, not only real ones.

## Where the idea came from

[markdown-it](https://github.com/markdown-it/markdown-it), MIT.

## Commits or pull requests

Commits `b364ce6deb` and `239c824f2e`.
