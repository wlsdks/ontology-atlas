---
title: "The download page's pictures are smaller, and hidden ones load later"
doc_type: improvement
status: current
area: release
date: 2026-11-20
result: "pictures before the first scroll: from 746 to 316 KB"
---

# The download page's pictures are smaller, and hidden ones load later

## The problem

The download page loaded 3.1 MB of pictures at the first visit, nearly all of them PNG. It also
loaded things the first view never shows: a strip of animation that plays after a press, and the
program of the map behind a link.

## What we did

The pictures are now WebP, written by the same browser that takes them, so no further tool is needed
(`scripts/download/webp.mjs`). The animation loads when somebody comes near it. The link prepares
the map when the pointer reaches it, not when it becomes visible.

## What it saved

All 36 pictures 7,036, then 3,047 KB. The first load of the Korean page at 1440 wide 3,132, then
1,762 KB. Then, before the first scroll, pictures 746, then 316 KB, and program code 4.3, then 2.8
MB (2026-11-20).

## What we compared it with

The same pictures as PNG. The text in them differs by at most 14 of 255 steps of colour.

## What it can miss, and when to go back

On a slow connection the first press on the link waits for what was once prepared. A new picture
added as PNG; a check reads the size from the WebP file.

## Where the idea came from

Google's [WebP](https://developers.google.com/speed/webp).

## Commits or pull requests

Commits `58538f5e84` and `8125dba940`.
