---
title: "A page loads only the letters it draws"
doc_type: improvement
status: current
area: release
date: 2026-11-20
result: "fonts of the Korean download page: from 2,136,146 to 562,874 bytes"
---

# A page loads only the letters it draws

## The problem

Every page loaded one font file of 2 MB with all Korean letters. English, Japanese and Chinese pages
did so as well, though they draw no Korean letter from it.

## What we did

The same font is published in 92 small parts. The browser loads a part when a letter in it appears.
The map is drawn by our own code, where the browser would have loaded every part, so
`product-glyphs.ts` names the parts for the letters that are drawn.

## What it saved

First visit in a browser window 1440 wide: the English download page 2,098,168, then 132,572 bytes
(2026-11-17); the Korean one 2,136,146, then 562,874; the Korean map 496,544 (2026-11-20).

## What we compared it with

Keeping the whole file for Korean pages. We had decided that first, on the belief that Korean needs
nearly all parts. Counting the letters of a real page showed 13 to 18 of 92, so the decision was
turned around three days later.

## What it can miss, and when to go back

A letter in none of the parts; a small font holds those since 2026-12-25
([a letter is shipped once](a-letter-is-shipped-once.md)). A page makes more
and smaller requests. The style sheet grew by 8.3 KB, compressed.

## Where the idea came from

[Pretendard](https://github.com/orioncactus/pretendard), SIL Open Font License 1.1, offers the parts
itself.

## Commits or pull requests

Commits `cf68c6b244` and `5db6bd84e0`.
