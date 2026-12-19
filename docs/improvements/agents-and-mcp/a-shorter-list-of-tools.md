---
title: "The list of tools an agent reads became a third as long"
doc_type: improvement
status: current
area: mcp
date: 2026-11-23
result: "from 263,560 to 85,784 bytes"
---

# The list of tools an agent reads became a third as long

## The problem

When an agent connects, the server sends a list of its tools. The program around the agent reads it,
and in some programs the model reads it too. Ours was 263,560 bytes. Most of it, 197,504, described
in full detail what each answer looks like.

## What we did

First a part that was repeated many times was written once. The next day the list kept only the top
level of each answer's description: the names of the fields and their types. The full descriptions
stay in the source, and tests check real answers against both. The text of the largest tool no
longer lists what its answers contain, since the answer shows it.

## What it saved

Descriptions of answers: 391,612 bytes, then 199,065, then 19,728. The whole list 263,560, then
85,784 bytes. The largest tool alone 24,118, then 14,545 (2026-11-22 and 23).

## What we compared it with

Leaving out the shape of the answers. Programs check an answer against it, so it stayed, open below
the top level.

## What it can miss, and when to go back

A program that relied on the details below the top level no longer finds them there. A check holds
the size, so it cannot grow back unnoticed.

## Where the idea came from

Our own count of the bytes.

## Commits or pull requests

Commits `1c641dc138`, `5d94b90bc6` and `423dc7ec30`.
