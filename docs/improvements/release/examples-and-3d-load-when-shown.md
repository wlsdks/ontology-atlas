---
title: "The example project and the 3D library load when they are shown"
doc_type: improvement
status: current
area: release
date: 2026-11-19
result: "876 KB fewer to read on nearly every page"
---

# The example project and the 3D library load when they are shown

## The problem

The example project, 876 KB, was part of a file that 148 of 151 pages read, also every screen of the
installed app, which never shows it. The library for 3D pictures was prepared on each screen because
one link in the side rail led to a screen that used it.

## What we did

Both are now loaded at the moment they are shown. The page that shows the example holds its waiting
picture until it is there. Pages made at build time still include what they need.

On 2026-12-25 the first-run stage, New folder and the workaround panel joined them (`asked-dialogs.ts`,
`HomePage.tsx`): every start of the app had loaded them, with a folder already open.

On 2026-12-28 the full page of a concept joined them. It was already asked for when a concept is picked,
but the map also took one small function from the same `index.ts`, and that one import kept the whole page
in the first load. The `index.ts` now gives out `loadFullDetail` in place of the page itself.

## What it saved

876 KB on 148 pages (2026-11-19). The 3D library: six screens load 5,469 to 5,801 KB in place of
6,017 to 6,349 (pull request 2094, September 2026). The three parts of 2026-12-25: 5 KB brotli of the
map's first load for the panel, and 96 KB raw of the shell for the two dialogs. Memory at the start did
not change in a way we could measure. The concept's page of 2026-12-28: the map's first load went from
926 to 875 KB brotli and from 420 to 414 files. The page itself is 10 KB of that; the rest is what only
it needed, such as the Markdown view and the note's editor.

## What we compared it with

No other way was recorded.

## What it can miss, and when to go back

One ordinary import in a shared file brings it all back, and nothing looks wrong. A limit on the
size of the first load is what shows it: `scripts/web/first-load-report.mjs`.

## Where the idea came from

The browser's own `import()`.

## Commits or pull requests

Commit `16c9369a33`; pull request 2094.
