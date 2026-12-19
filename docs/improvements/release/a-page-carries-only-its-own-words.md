---
title: "A page of the website carries only the words it shows"
doc_type: improvement
status: current
area: release
date: 2026-11-17
result: "the first page went from 516,936 to 128,241 bytes"
---

# A page of the website carries only the words it shows

## The problem

Every page contained all texts of the whole app in its language. The download page was 619 KB, and
480 KB of that were texts it never shows.

## What we did

The pages for visitors get a short list of the texts they use. The other screens load all texts
once, as a separate file that the browser keeps. A test follows what each page really uses and fails
when a text is missing or no longer needed. The list is `src/i18n/gateway-messages.ts`.

## What it saved

The Korean first page 516,936, then 128,241 bytes; compressed 143,892, then 33,782. The program code
it names 4.66, then 3.15 MB (2026-11-17).

## What we compared it with

Moving the first page to a separate part of the site, refused: opening a folder would then have
started the app again between two screens.

## What it can miss, and when to go back

A text that is chosen while the page runs. The test follows names in the source, so such a text has
to be listed by hand.

## Where the idea came from

Our own measurement of the page.

## Commits or pull requests

Commits `322ae89841` and `0c03f5e30b`.
