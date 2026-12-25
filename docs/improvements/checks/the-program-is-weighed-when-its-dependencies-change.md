---
title: "The MCP program is weighed when its dependencies change"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "a local run after an edit to a Rust crate no longer makes a release build only to weigh it: 96 s in 16 of 113 runs, 26 minutes in 13 hours"
---

# The MCP program is weighed when its dependencies change

## The problem

The program that agents talk to may be 20 MiB, and every edit to any Rust crate built it as a release does
to weigh it. That build joins all its code into one piece and takes a minute or more. From 24 December
20:25 to 25 December 09:26 it ran in 16 of 113 local runs, 96 s each on average.

It never found a program over the limit. In all 24 recorded runs it failed once, because the program was
not there. On 24 December the program did go over, but only on Linux; the one a Mac builds was under it.
On 25 December the Mac's was 17.9 MiB.

## What we did

A local run weighs the program when a manifest, a build script, the lockfile or the gate itself changes. A
new dependency can add megabytes. An edit to a source file adds kilobytes.

## What it saved

26 minutes of 13 hours of checks, or 3 %, calculated from the recorded runs.

## What we compared it with

- A limit of its own for the Mac, to stand for Linux. The two do not grow alike.
- Weighing the program each day on GitHub. It would find a slow growth sooner, for five minutes a day and
  a change to a workflow. Worth doing if a release is ever held by it.

## What it can miss, and when to go back

Slow growth on Linux shows in the full set of checks that every release needs, as before, and then holds
that release. Weigh it daily on GitHub if that happens.

## Where the idea came from

The recorded local runs, sorted by the time of each check, and the question what each has ever found.

## Commits or pull requests

The commit that added this file.
