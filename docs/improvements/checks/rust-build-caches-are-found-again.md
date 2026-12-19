---
title: "CI finds its stored Rust builds again"
doc_type: improvement
status: current
area: process
date: 2026-12-12
result: "the Rust jobs of one pull request went from 15 m 52 s to 7 m 42 s"
---

# CI finds its stored Rust builds again

## The problem

CI stores compiled libraries so that the next run need not build them. Yet many runs built
everything again. There were five separate reasons, and each looked like an ordinary slow run.

## What we did

(1) The list of crates to test sat in the job's environment, which is part of the store's name, so
each selection looked under another name. It moved to the one step that reads it. (2) The storing
tool dropped libraries with a hyphen in their name; a newer version keeps them. (3) One job built
with other settings than the stored build. Both now use one setting, held by a test. (4) When `main`
skipped the Rust jobs, nothing refreshed the store; it now refreshes even then. (5) Old entries
filled the 10 GB GitHub allows; a job now removes replaced ones.

## What it saved

Pull request 4399, before and after (2026-12-12): Rust jobs 15 m 52 s, then 7 m 42 s. The Windows
job recompiled 656 units before; its two successors recompiled 48 and 27, all our own code.

## What we compared it with

A compile cache shared by machines (sccache), still a candidate.

## What it can miss, and when to go back

A new reason of the same kind, which again looks like a slow run. Count the recompiled units, not
the minutes.

## Where the idea came from

[rust-cache](https://github.com/Swatinem/rust-cache), LGPL-3.0, used as a CI step.

## Commits or pull requests

Commits `076aab6c36`, `935fc60ce6`, `64d5917e8a`, `2c2ca3ba54`, `e0044ad380`; pull request 4399.
