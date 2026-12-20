---
title: "Nothing is merged while a release is being made"
doc_type: improvement
status: superseded
area: process
date: 2026-12-13
result: "not measured; a repeated release no longer picks up changes nobody expected"
superseded_by: docs/improvements/ways-of-working/main-keeps-merging-during-a-release.md
---

# Nothing is merged while a release is being made

## The problem

A release takes the newest state of main. If it has to be made again, it took whatever had been
merged meanwhile. Sessions asked each other by message to wait, and once a merge that was already
running had to be stopped by hand.

## What we did

The command that merges looks whether the release workflow is running. If so, or for 15 minutes
after a new version number, it merges nothing and waits. Checks go on, so a ready change merges as
soon as the release has ended. The code was `scripts/lib/landing/pr-land/release-hold.mjs`, deleted
on 2026-12-20 when a release began to take a tag on any commit main had.

## What it saved

Not measured.

## What we compared it with

Messages between the sessions, the state before. A flag that somebody sets: the running workflow
already says it and cannot be forgotten.

## What it can miss, and when to go back

A release that hangs holds everything. Cancelling it is the way out. A merge made by hand on GitHub
does not ask; our rules forbid that.

## Where the idea came from

Often called a code freeze; here it is short and automatic.

## Commits or pull requests

Commit `35ef0e061e`.
