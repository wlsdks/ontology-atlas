---
title: "Git starts only for what its files do not already say"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "The same presses start Git 3.3 times less, and the Git tests take 679 s where they took 1,998 s"
---

# Git starts only for what its files do not already say

## The problem

Before each Git command the app asks Git which programs the repository's settings name, so that none
of them runs. The answer was kept only once the settings file was two seconds old. Where the
repository is and which commit is checked out was asked again each time too. The tests that drive
real Git started it 155,700 times, and on macOS they pushed their CI job past its 25 minutes.

## What we did

- What the settings name is kept with the text of the settings, and that text is read and compared
  before every command (`crates/hardened-git/src/named_programs.rs`).
- Git says once where the repository is. The checked-out commit is read from Git's own two files
  each time (`without_a_start.rs`).
- Git starts by its path, and a run ends when its output closes (`program.rs`, `runner.rs`).
- A stopped merge lists its index once, not twice. A test's repository begins with one start.

## What it saved

Measured on 2026-12-24 on an 18-core Mac, every test on both versions one right after the other,
three at a time, one round. Other work ran beside it.

| | Before | After |
|---|---|---|
| Git tests, summed | 1,998 s | 679 s |
| Starts by the app in them | 135,771 | 41,231 |
| Starts by the tests themselves | 19,976 | 11,932 |

## What we compared it with

A prepared repository copied for each test: the tests' own starts were 13 % of all, so most of the
time would have stayed.

## What it can miss, and when to go back

A setting in a file that the settings include is asked for each time, so it is never old. If a place
or a commit is ever shown wrong after a change outside the app, look in `without_a_start.rs` first.

## Where the idea came from

Our own count of every start.

## Commits or pull requests

`5194e49281`, `b3bf75f49e`, `58b4d552e4`
