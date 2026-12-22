---
title: "Rust tests no longer read the Git settings of the computer they run on"
doc_type: improvement
status: current
area: process
date: 2026-12-23
result: "22 of 2,586 tests failed on one Mac and passed in CI; now none fail"
---

# Rust tests no longer read the Git settings of the computer they run on

## The problem

Many tests of the app make a small Git repository and add files to it. Git also reads the settings
of the person at the computer. On one Mac a global ignore file names `.env`, a common setting, so
Git refused to add the `.env` file those tests plant. In one night three builders each met the same
failures, looked for a fault in their own change, and found the cause again. Two of them ran the
checks a second time for it.

## What we did

`pnpm rust:test` gives Git an empty folder for its settings while the tests run, and deletes it
afterwards. The code is in `scripts/ci/rust-test.mjs`. Tests that need a setting still make their
own.

## What it saved

On the Mac named above, the tests of the `ontology-atlas` package on one commit, one run each on
2026-12-23: 22 of 2,586 failed before, none after. The runs took 100 and 94 seconds.

## What we compared it with

Each brief could name two environment variables. Two of them did. One builder forgot the variables
in one run and lost it, and a brief without that line lost one too.

## What it can miss, and when to go back

`cargo test` and `cargo nextest` run by hand still read the person's settings. A test that means to
check how the app treats a person's settings must plant them itself.

## Where the idea came from

The JavaScript tests already did this, in `scripts/lib/test-git/own-git-config.mjs`.

## Commits or pull requests

The commit that adds this file.
