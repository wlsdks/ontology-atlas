---
title: "The app no longer carries the website inside it"
doc_type: improvement
status: current
area: release
date: 2026-11-19
result: "the program went from 45.4 to 29.4 MB, an update from 66.4 to 50.5 MB"
---

# The app no longer carries the website inside it

## The problem

The Mac app holds its screens inside the program file. We had put in the whole website: films,
pictures for social networks, the download page, example pages. Every update sent them again.

## What we did

The app's build removes what only the website serves. The list names what to leave out, so a new
screen is included without anybody thinking of it. `scripts/desktop/check-app-folder.mjs` fails when
a file is in the app that it does not use.

## What it saved

The program 45,350,704, then 29,449,648 bytes. A compressed app, as an update sends it, 66.4, then
50.5 MB (2026-11-19, local build).

## What we compared it with

A list of what to include, not chosen: a forgotten screen would then be missing in the app.

## What it can miss, and when to go back

A link in the app to a page that is left out. A test reads the list of screens and the links and
fails on such a link; a path that is missing anyway leads to the map and not to an empty window.

## Where the idea came from

Our own look into the program.

## Commits or pull requests

Commit `ffcc227c09`.
