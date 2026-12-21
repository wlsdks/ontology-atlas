---
title: "A new version of a Rust library waits seven days before we take it"
doc_type: improvement
status: current
area: process
date: 2026-12-21
result: "not measured; on the first refresh it held back 26 versions younger than a week, one published the day before"
---

# A new version of a Rust library waits seven days before we take it

## The problem

The JavaScript packages already waited: pnpm takes no version published less than seven days ago,
so a release made from a stolen account has a week to be found and pulled. The Rust libraries had
no such wait. Nothing refreshed them on a schedule either, so 294 of 775 locked versions had a
newer compatible release, and the first plain refresh would have taken 26 versions less than a
week old, among them the async runtime published the day before.

## What we did

Cargo, the Rust package tool, has the same setting. `.cargo/config.toml` at the repository root
sets `global-min-publish-age = "7 days"`. `cargo update` now picks the newest version that is at
least a week old and prints the newer one it passed over. `SECURITY.md` describes it beside the
pnpm setting, with the one command that takes a younger version for an urgent security fix.

## What it saved

Not measured: it removes a risk, not a cost. On 2026-12-21 a refresh with the setting chose the
same versions as a refresh followed by a hand check of every publish date against the crate index.

## What we compared it with

A script that reads each publish date from Cargo's local index copy and pins younger versions
back. It gave the same lock file, but it parsed a file format Cargo does not promise, and each
later refresh would have had to remember to run it.

## What it can miss, and when to go back

A build from the committed lock file resolves nothing, so the setting acts only when someone
refreshes. A bad release that nobody notices within a week still arrives.

## Where the idea came from

The Cargo reference, [Configuration](https://doc.rust-lang.org/cargo/reference/config.html), and
this repository's own pnpm setting (`minimumReleaseAge` in `pnpm-workspace.yaml`).

## Commits or pull requests

The commit that adds this file; its message carries the counts above.
