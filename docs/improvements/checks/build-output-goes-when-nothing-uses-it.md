---
title: "Old build output goes when nothing uses it, not when it is old"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "19.4 GB listed as removable, and the next build compiles nothing again"
---

# Old build output goes when nothing uses it, not when it is old

## The problem

A worktree's build folder reaches 5 to 70 GB, because Cargo keeps every piece it ever built. It does
not record when it used one, so deleting by age takes the libraries every build still needs.

## What we did

`pnpm worktrees:prune-builds` keeps what was built in the last seven days and everything that was
built against, which it reads from the notes Cargo writes. It lists the rest and removes it only with
`--apply`.

## What it saved

In the main checkout, 70 GB, it lists 1,000 folders with 19.4 GB in 9 s. On a worktree whose pieces
were dated 18 days back before one build, 1,504 of 1,671 went and the next build compiled nothing
(2026-12-19).

## What we compared it with

`cargo clean`, which makes the next build start from empty. Cargo's own collector, which covers its
download folder only.

## What it can miss, and when to go back

A worktree nobody built for a week is emptied, so its next build is a slow one. Space that copied
files share returns only when the last copy goes, so the disk may gain less than the list says.

## Where the idea came from

Cargo's description of its [build cache](https://doc.rust-lang.org/cargo/reference/build-cache.html).

## Commits or pull requests

The commits of branch `feat/seeded-worktrees`, up to `f33b5489eb`.
