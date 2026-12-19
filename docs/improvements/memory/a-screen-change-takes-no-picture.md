---
title: "Changing the screen no longer leaves a picture in memory"
doc_type: improvement
status: current
area: desktop
date: 2026-12-19
result: "two tours of all screens end at 452 MB instead of 976"
---

# Changing the screen no longer leaves a picture in memory

## The problem

The app's memory grew with every change of screen. The browser feature for smooth changes (view
transitions) takes a picture of the old screen. The system's browser engine keeps each of those
pictures until the page ends.

## What we did

We found it with an empty page without any of our code: it grew by 27.5 MB for each change in a
window of 1728 by 1083. Our two halves, fading out and fading in, never overlapped, so no picture
was needed. Now the real screen fades out, the new one is put in place, and it fades in. The code is
in `src/app/providers/AppShell.tsx` and `app/styles/base-motion.css`.

## What it saved

Before, a copy of the app grew from 363 to 1,224 MB over three tours of nine screens. After two
tours it ended at 976 MB before and at 452 MB after (2026-12-19, macOS 26.6.2).

## What we compared it with

Collecting garbage and hiding the window: neither frees a picture. Only an old picture that is never
drawn is not kept.

## What it can miss, and when to go back

The new screen is now built between the halves, 11 to 39 ms, up to 65 on a first visit. Look again
when a newer system no longer keeps the pictures.

## Where the idea came from

Our own reduction to an empty page.

## Commits or pull requests

Commit `7b0d533c21`.
