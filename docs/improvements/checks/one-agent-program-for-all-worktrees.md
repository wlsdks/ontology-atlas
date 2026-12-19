---
title: "A program built in one worktree is used by the others"
doc_type: improvement
status: current
area: mcp
date: 2026-12-12
result: "not measured after; before it, 54 builds in three days at 35 to 45 s each"
---

# A program built in one worktree is used by the others

## The problem

Every parallel piece of work has its own copy of the repository. In three days the server program
for agents was built 54 times, 35 to 45 s and 78 s of processor time each, mostly from sources
another copy had already built. 14 of 149 sessions started without the program, so their tools never
appeared, and 23 were refused an outdated one.

## What we did

A finished and checked build is stored in the Git folder all copies share. Its name is a hash of
everything that can change it: the sources, the compiler's version, the build settings. A build
first looks there. A new copy of the repository gets the program when a matching one exists, and
builds nothing when none does. The code is in `scripts/mcp/server-build/program-cache.mjs`.

## What it saved

How many builds it saves was not counted.

## What we compared it with

One shared build folder for all copies, refused: two branches can pick up each other's output.

## What it can miss, and when to go back

A build input missing from the name. The compiler's version is in it because a mix of two versions
left one copy without a program on the same day. CI never uses the store.

## Where the idea came from

Storing results under the hash of their inputs, as Nix and Bazel do.

## Commits or pull requests

Commit `2791ba9c59`; the count is in `docs/specs/2026-12-12-shared-machine-resources.md`.
