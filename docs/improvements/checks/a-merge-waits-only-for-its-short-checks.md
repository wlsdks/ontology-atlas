---
title: "A merge waits only for its short checks, and main is not left red"
doc_type: improvement
status: current
area: process
date: 2026-12-31
result: "calculated: the last joined branch would have merged 38 minutes earlier; how long main stays red is not measured yet"
---

# A merge waits only for its short checks, and main is not left red

## The problem

The checks a merge must pass took 4.7 minutes (median, 187 pull requests of 26 to 31 December 2026). Yet
branches that join several pieces of work waited longer: nine of 13 stood finished for 1 to 182 minutes,
while somebody waited for the long runs they had started by hand.

Those long runs did find faults, but on `main` nobody had to repair them. From 24 to 31 December the one
for Windows and Linux was red 44 % of the time and the browser suite 20 %. Once the app could not be built
on either system for nine hours. Each release then began with repairs.

## What we did

Every merge waits for its own short checks alone. After a joined branch, both long runs start on `main` at
once. A red one is repaired before other work, or what broke it is taken back within two hours. A release
starts only when they are green.

Two quick looks moved in front of the merge: Rust code that only Windows or Linux compiles, and the
website's pages. The rules are in `scripts/lib/landing/pr-land/main-health.mjs` and
`.github/workflows/windows-beta-check.yml`.

## What it saved

**Calculated** for the joined branch of 31 December: merged at about 10:30 instead of 11:08. The time `main`
is red is not measured yet.

## What we compared it with

The long runs before every merge: 19 to 24 minutes each, and more red merges waiting for each other. A line
in which GitHub tests merges one by one: not offered for a personal account.

## What it can miss, and when to go back

A fault of a joined branch can reach `main` for about half an hour. No program enforces the two hours. Go
back if after two weeks `main` is still red more than 15 % of the time.

## Where the idea came from

How ten open source projects of a like kind merge, read from their workflow files. Most test the changed
parts before a merge and the rest after it.

## Commits or pull requests

Branch `chore/short-merge-green-main`. The figures come from GitHub's records of those days. Before it:
[one run every four hours](one-whole-run-checks-windows-and-macos.md).
