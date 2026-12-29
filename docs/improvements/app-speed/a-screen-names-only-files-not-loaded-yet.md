---
title: "A screen names only the files that are not loaded yet"
doc_type: improvement
status: current
area: map
date: 2026-12-29
result: "the map's first load went from 882 to 875 KB, with no code removed"
---

# A screen names only the files that are not loaded yet

## The problem

The map loads the address of every other screen first, so that a link can open it. Beside each address
the build writes the files to fetch along with that screen, up to 128 names. In the map's first load 28
files held 4,834 such names. 600 of them were files that the app had already loaded when it started.
Two new pages took the first load to 882 KB, over the limit of 880.

## What we did

The build leaves out the names of files the app's document loads itself. A screen can ask for more only
after those are there, so naming them again did nothing. `scripts/vite/files-loaded-at-start.ts` holds
the rule; the website's build is unchanged.

## What it saved

882.3 KB, then 875.1 KB of brotli for the map's first load (2026-12-29, `pnpm build:app`, one build each;
a build gives the same bytes each time). With the lists and the names' hashes taken out, all 1,134
script names hold the same code in both builds.

## What we compared it with

Raising the limit, which was done twice in December for one kilobyte each: the lists grow with each new
screen, so it would come back. Leaving the lists out altogether would save 53 KB more, but a screen
would then learn of its files one level after another. How much later it opens was not measured.

## What it can miss, and when to go back

A second document in the app that starts from another file would not have loaded the same ones. The
rule reads every entry of the build as one, so it would have to be split then.

## Where the idea came from

Vite's own setting for these lists, [`build.modulePreload`](https://vite.dev/config/build-options#build-modulepreload).

## Commits or pull requests

Pull request 5491.
