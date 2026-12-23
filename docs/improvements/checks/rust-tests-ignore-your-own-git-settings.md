---
title: "Rust tests no longer read the Git settings of the computer they run on"
doc_type: improvement
status: current
area: process
date: 2026-12-23
result: "Settings that failed 611 of 5,474 tests now fail none, whichever command runs them"
---

# Rust tests no longer read the Git settings of the computer they run on

## The problem

Many tests make a small Git repository and add files to it. Git also reads the settings of the
person at the computer. On one Mac a global ignore file names `.env`, a common setting, so Git
refused to add the `.env` file those tests plant, and 22 tests failed there that pass in CI. In one
night three builders each looked for the fault in their own change.

The first fix gave Git an empty settings folder in `pnpm rust:test` only. The same day the failures
came back in a run started with `cargo nextest`.

## What we did

The test program itself now drops the settings, before its first line runs, so it does not matter
who starts it. That is one small crate for tests only (`src-tauri/crates/test-git-settings`), which
every test program that runs Git links. The fix in `pnpm rust:test` and eleven separate workarounds
in test files are gone. The app still obeys a person's settings.

## What it saved

Every Rust test, started with `cargo nextest` on that Mac on 2026-12-23, one run each. With the
Mac's own settings 22 of 5,474 failed for them before and none after. With settings chosen to do
harm (an ignore file naming `.env`, `*.md` and source files, signed commits, a hook that always
fails, other line ends) 611 failed before and none of 5,475 after.

## What we compared it with

The settings in Cargo's own configuration: they would also reach the app a developer starts. A
nextest setup script: `cargo test` does not run it. A line in each test's Git helper: that is what
eleven files did, and most still read the ignore file.

## What it can miss, and when to go back

A new crate whose tests run Git must link the crate; without it, its tests read the settings again.
A test about a person's settings must plant them itself.

## Where the idea came from

The JavaScript tests already did this, in `scripts/lib/test-git/own-git-config.mjs`. The function
that runs first is from [`ctor`](https://crates.io/crates/ctor) (Apache-2.0 OR MIT).

## Commits or pull requests

`4e1ed0b3c1` is the first fix. The commit that adds `test-git-settings` is the second.
