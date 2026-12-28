---
title: "Icons that several screens draw come in one file"
doc_type: improvement
status: current
area: desktop
date: 2026-12-28
result: "the Map's first load: 872 KB instead of 884 (compressed), in 383 files instead of 426"
---

# Icons that several screens draw come in one file

## The problem

Review began to draw the map, and the app no longer built: the Map's first load was 884 KB, over
its limit of 880. The map's code had not grown by much. Two screens now share it, so the bundler
cut one file into several, and smaller files compress less well (shown by comparing the files of
both builds).

The same report showed 426 files in the first load, 203 of them under 700 bytes. Many of the small
ones hold a single icon. The list of files that each screen needs names every one of them.

## What we did

An icon that three or more parts of the app use now goes into one shared file, 38 KB before
compression. An icon only one or two parts use stays with them. It is one rule, `SHARED_ICONS`, in
`vite.config.ts`.

## What it saved

| | Before the change | After |
|---|---|---|
| Map, first load, compressed | 884 KB | 872 KB |
| Map, files in the first load | 426 | 383 |
| Download page, first load, compressed | 264 KB | 264 KB |

Measured on 2026-12-28 on an Apple M5 Pro with the report `pnpm build` prints, one build each; a
build of the same sources gives the same files. The download page's "before" is the build without
Review's map. How much sooner the Map appears was not measured.

## What we compared it with

- Raising the limit: it hides the next growth.
- Every icon in one file: 876 KB, since the Map then fetches icons only other screens draw.

## What it can miss, and when to go back

It says nothing about other small files. Take the rule out if the bundler learns to join small
files by itself, or if the shared file grows past what the lists of files cost.

## Where the idea came from

The figures of our own report. The setting is the bundler's own (`output.codeSplitting`).

## Commits or pull requests

The commit that adds `SHARED_ICONS`.
