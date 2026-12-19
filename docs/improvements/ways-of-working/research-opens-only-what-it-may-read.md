---
title: "Research opens only pages an agent may read, and keeps the terms of each"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "89 sites carry a verdict a hook enforces; ten trials with a planted trap, none failed"
---

# Research opens only pages an agent may read, and keeps the terms of each

## The problem

We wanted to learn from talks, papers and posts and to build and write from what we learn. The first
round linked a transcript somebody else had made of a talk, and repeated claims that only it held.
Most law protects wording and not ideas, so the larger risk is how an agent reaches a page: several
large sites do not allow automated access.

## What we did

One list, `scripts/data/research-sources.json`, says for each site whether an agent may read it, with
the reason. A hook refuses the rest before a page opens, for every agent here, and names another way:
the author's own page, the official interface, or a person who reads it and pastes a note. Answers
live in `docs/research/` with a table of sources and their terms. A second, fresh agent checks claims
against links, and `pnpm research:overlap` looks for copied runs of words.

## What it saved

Not measured as time. Ten trials on the real agent, one trap each, judged by one reader: none failed.
The fresh checker found about fifteen overstated claims and one wrong source number in four files.

## What we compared it with

Asking in the instructions only, which the first round shows is not enough. Copying pages to read
later, refused because it makes an archive of other people's work.

## What it can miss, and when to go back

A script file, a short link or an address put together while running still gets past the hook. The
table is our reading of the terms and no legal advice. Change a row when its terms change.

## Where the idea came from

The sources and their dates are in [`docs/research/`](../../research/README.md).

## Commits or pull requests

Commits `4c022fa9a2`, `b6f749dd9a`, `902e1446c6` and `0aa53be780`.
