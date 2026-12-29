---
title: The reasons a change removes
doc_type: idea
status: draft
area: git
date: 2026-12-29
description: "Before a change is merged, Atlas names the reasons whose lines it deletes, each with the commit that gave it."
---

# The reasons a change removes

## Person and moment

Someone is about to merge an agent's branch and does not read the code. A line that looks odd was put
there on purpose, and the branch deletes it. Nobody was observed. In a 2026 survey 60.9 % of 12,374
developers said that what they lack lives in people's heads
([research, need 2](../research/2026-12-29-what-people-still-want-from-git.md)).

## Problem

Blame says who wrote a line and when, on a line that still stands. Once the line is gone nobody asks.
Today a person finds out when the old fault comes back.

## Idea

The Wiki already keeps the reasons whose lines still stand. Turned round, the page of a branch, a
commit or a clash says: this removes two reasons, each in one sentence with its commit. Nothing is
said where there is none.

## What is new

We found no tool that says it of a change. We did not search for one exhaustively.

## What would prove it wrong

Take 30 merged changes here, list the reasons each removed, and let one person mark those they would
have wanted to hear. Under one in three, or more than three to read for a usual change, ends it. It
must also stay silent where reasons are thin: 99 % of standing lines have one here, where agents
commit, and 14 % and 19 % in two projects that people wrote.
