---
title: "A new version of a Rust library waited seven days before we took it"
doc_type: improvement
status: historical
area: process
date: 2026-12-21
result: "not measured; tried for two days, dropped because an official release is to be used at once"
---

# A new version of a Rust library waited seven days before we took it

## The problem

The JavaScript packages already waited: pnpm takes no version published less than seven days ago,
so a release made from a stolen account has a week to be found and pulled. The Rust libraries had
no such wait. Nothing refreshed them on a schedule either, so 294 of 775 locked versions had a
newer compatible release, and the first plain refresh would have taken 26 versions less than a
week old, among them the async runtime published the day before.

## What we did

From 2026-12-20, `.cargo/config.toml` set Cargo's `global-min-publish-age = "7 days"`, so
`cargo update` picked the newest version at least a week old. On 2026-12-21 the owner decided that
an official release may be used at once: a version published less than seven days ago is no
reason to hold an update back. The setting was removed the same day. Official still means stable:
no pre-release, no release candidate, no yanked version.

## What it saved

Not measured. While it was set it held back what the next refresh then took: 31 newer versions,
among them the async runtime tokio 1.55.0, zip 9.10.0, libc 0.2.192 and plist 1.11.0, each
published between 2026-12-17 and 2026-12-20; a third version of windows-link beside the two already
locked; and one package new to the lock, android_system_properties.

## What we compared it with

A script that read each publish date from Cargo's local index copy and pinned younger versions
back. It gave the same lock file, but it parsed a file format Cargo does not promise.

## What it can miss, and when to go back

Without the wait, a bad release that is found and pulled within a week can still reach the lock
file if a refresh runs in that week. Reading the release notes of a network, parsing or
unsafe-heavy library before taking it, and `cargo audit` before every release, are what remain. The
pnpm wait (`minimumReleaseAge`) was removed the same day for the same reason
([its file](javascript-packages-wait-seven-days.md)).

## Where the idea came from

The Cargo reference, [Configuration](https://doc.rust-lang.org/cargo/reference/config.html), and
this repository's own pnpm setting (`minimumReleaseAge` in `pnpm-workspace.yaml`).

## Commits or pull requests

Commit `e50ee54582` added the setting; the commit that removes it carries the owner's reason.
