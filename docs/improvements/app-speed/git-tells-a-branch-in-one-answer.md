---
title: "Git tells the branch, its commit and its upstream in one answer"
doc_type: improvement
status: current
area: git
date: 2026-12-26
result: "the branch questions of a Git status took 53 ms and take 18 ms"
---

# Git tells the branch, its commit and its upstream in one answer

## The problem

The screens ask for the Git status again and again. For the branch alone, Atlas started Git six
times: its name, its commit, the short form of it, its upstream, and how far the two are apart. A
branch switched between two of these questions gave an answer that mixed two branches.

## What we did

Atlas asks which branch is checked out, and then asks for everything about it in one
`git for-each-ref` (`CheckedOutBranch` in `src-tauri/crates/git-calls/src/repo.rs`).

## What it saved

The Git commands alone, run one after another in this repository on 2026-12-26 on a Mac that was
doing other work: 52.6 ms for the six and 18.1 ms for the two, the middle of 15 runs each. The
screens themselves were not measured.

## What we compared it with

Reading the files in the Git folder without Git. Atlas does so where a plain file answers, but how
far a branch and its upstream are apart needs the commits.

## What it can miss, and when to go back

A checkout with no branch, or a branch with no commit yet, still asks the older questions, since
there is no branch to list.

## Where the idea came from

[The fields of `git for-each-ref`](https://git-scm.com/docs/git-for-each-ref) name the upstream and
the distance. Git runs as a separate program, and no text or code of it is copied.

## Commits or pull requests

Commit `38b784ab32`.
