---
title: The app carries each letter of its font once
doc_type: improvement
status: current
area: release
date: 2026-12-25
result: "the program is 1.8 MB smaller; a page with a letter such as ł fetches 0.64 MB of fonts, not 2.30"
---

# The app carries each letter of its font once

## The problem

A review of the Linux program found it large: 62.7 MB in 2.17.13, 21.3 of them fixed data. We looked
inside it. The page's own files take 9.8 MB, the tables that read eight programming languages about 8,
the Japanese order of names 1.1, and nothing of the website is left. One thing was there twice.
Pretendard, our font, came as 92 small parts and as one whole file of 2.06 MB behind them, for the
2,307 letters no part has. The other 12,029 letters of that file were in the parts already.

## What we did

A script takes the 2,307 letters out of the whole file into a small font, which replaces it
(`scripts/design/build-rare-letters-font.py`, `src/app/fonts.css`).

## What it saved

- The font file: 2,057,688, then 215,096 bytes.
- The Linux program built from the same source for Arm: 84,404,712, then 82,569,704 bytes (one build
  each, without the release's last linking step).
- An English page with Korean words and accented names: 2,299,464, then 644,544 bytes of fonts.

All 2,307 letters have the same outline and width at two weights, and four pictures of a test page,
English and Korean, are the same to the pixel (2026-12-25, Chromium).

## What we compared it with

Only the whole file in the app, without the parts: 2.96 MB smaller, but the window would then unpack
every letter for the first one. We did not measure that memory.

## What it can miss, and when to go back

The small font is made by hand after an upgrade of Pretendard; `src/app/fonts.test.ts` fails until
then.

## Where the idea came from

The review, and fontTools (MIT). The SIL Open Font License asks a changed font to take another name,
so the file calls itself Atlas Rare Letters.

## Commits or pull requests

The commit that adds this file.
