---
title: "A browser test run builds the site only when something in it changed"
doc_type: improvement
status: current
area: process
date: 2026-10-09
result: "a repeated build went from 47 s to 0.5 s"
---

# A browser test run builds the site only when something in it changed

## The problem

In two weeks, `pnpm build` ran 335 times at about 52 s each. Most of those runs came after editing
only the test, not the site.

## What we did

The build writes down a hash of everything it read: all files except tests, plus the Node version
and the settings that reach the page. The next run compares the hash and skips the build when it is
the same. Browser tests also run against the built site in place of the development server, from
three specs on. Today this is `scripts/web/build-unless-built.mjs`.

## What it saved

A repeated build took 47 s before and 0.5 s after. One spec took 47 s on the development server and
28 s on the built site, after one build of 47 s, so from three specs one build is cheaper
(2026-10-09).

## What we compared it with

The development server. It builds each page when it is first opened, and it draws differently from
the site that CI tests. It was also reused by mistake when one was still running.

## What it can miss, and when to go back

A build input the hash does not name. CI always builds from nothing.

## Where the idea came from

The idea behind every build tool; here it is one small script.

## Commits or pull requests

Commits `2d94f3f3d9` and `79209e8adc`.
