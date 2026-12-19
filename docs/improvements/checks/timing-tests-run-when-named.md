---
title: "Tests that measure time run only when somebody asks for them"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a test that failed two times in four with nothing wrong no longer stops a local run"
---

# Tests that measure time run only when somebody asks for them

## The problem

One test compares two processor times, to catch work that grows faster than the folder. It ran among
thousands of others whenever somebody ran a folder of tests. On a busy Mac it failed two times in
four with nothing wrong.

## What we did

These tests have their own project, `perf`. A run started on this machine includes it only when the
command names the file or the project. CI measures on every change, in a job of its own where
nothing else runs. The rule is in `vitest.config.ts`.

## What it saved

No time is the point here: a red result now means something. The two failures in four were counted
on 2026-12-19.

## What we compared it with

A wider allowed ratio. It would let the slowdown through that the test exists to catch.

## What it can miss, and when to go back

A slowdown is seen only when the pull request runs. If slow code keeps reaching pull requests, name
the measuring tests for the files it touches.

## Where the idea came from

Our own runs; no outside source.

## Commits or pull requests

Commit `8f16c18b97`.
