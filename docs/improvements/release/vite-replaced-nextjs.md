---
title: "The screens are built with Vite, not with Next.js"
doc_type: improvement
status: current
area: desktop
date: 2026-11-28
result: "first build from 17.5 to 8.8 s; peak memory from 6.3 to 2.8 GB"
---

# The screens are built with Vite, not with Next.js

## The problem

The app and the website are plain files and need no server. The framework we used is made for
servers, and we used none of its server. A build took 31 s and up to 3.3 GB of memory by the
specification, and 13 s passed from the start of the development server to the map.

## What we did

One Vite build makes both. The pages of the website are written as finished HTML; the app gets its
own folder without the files only the website needs. `pnpm build:vite` builds the two side by side.

## What it saved

The middle of three builds at load 4 to 7 (2026-11-28): first build 17,538 ms, then 8,786; repeated
11,242, then 8,388; largest memory at a first build 6,262,480 KB, then 2,822,736.

## What we compared it with

We had set a rule before the work: no more than 80 % of the old time. The first version failed it: a
repeated build took 112 %. The profile showed pages waiting one after another for Git to tell their
dates. Pages now ask together, and the rule holds.

## What it can miss, and when to go back

A page that differs from before: every public page was compared with its old form until no
difference was left. A repeated build gains least, 11.2 to 8.4 s, so it is the first value to watch.

## Where the idea came from

[Vite](https://github.com/vitejs/vite), MIT.

## Commits or pull requests

Commits `33cdd28aa8`, `e49518157b`, `b30766f617`; `docs/specs/2026-11-27-ui-on-vite.md`.
