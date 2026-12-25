---
title: "The chat panel is fetched after the first screen"
doc_type: improvement
status: current
area: agents
date: 2026-12-25
result: "the Map's first load: 909 KB instead of 1,011 (compressed)"
---

# The chat panel is fetched after the first screen

## The problem

The Map fetched the whole chat panel before anyone opened a chat. The code already fetched the
panel's body on demand, and did so in vain: the thin frame that every screen imports stood in the
same file, so the body came along with it. We had raised the limit on the first load twice in one
day, by 11 KB, before we asked what filled it.

## What we did

The frame and the body are now two files, `AcpChatPanel.tsx` and `AcpChatPanelBody.tsx`. One loader,
`panel-body.tsx`, fetches the body for every kind of chat panel. It also fetches the body once the
first screen rests, so the first chat should not wait for it.

## What it saved

The Map reads 909 KB of compressed script instead of 1,011, and 3,002 KB instead of 3,370 before
compression (`scripts/web/first-load-report.mjs`). The body itself is 65 KB; the rest is code that
only the body used. The limit went from 1,012 KB to 920. We did not measure the time saved.

## What we compared it with

Raising the limit again, which costs nothing on the day and hides the next mistake.

## What it can miss, and when to go back

One ordinary import of the body from a screen brings it all back. The limit fails the build then.
A chat opened before the first screen rests waits for the file, which the app reads from its own
disk.

## Where the idea came from

The report of the first load, sorted by size.

## Commits or pull requests

The pull request that adds this file.
