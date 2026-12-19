---
title: "A file's times are trusted only on disks that really keep them"
doc_type: improvement
status: current
area: desktop
date: 2026-11-19
result: "correct on every disk; on such a disk 10,000 files reopen in 575 ms, not 23"
---

# A file's times are trusted only on disks that really keep them

## The problem

To know whether a file changed, the app compares its size and times. One time is set by the system
at any change and cannot be set back by a program. Disks such as USB sticks (FAT and exFAT) do not
keep it, and macOS then gives another time in its place. A change that put the other time back was
invisible, and the app showed the old text.

## What we did

The app asks which file system a folder is on. On a list of known good ones it trusts the times.
Everywhere else it hashes every file. On Windows the right time is now read from the system as well.
The rule is in `src-tauri/crates/vault-index/src/stamps.rs`, and a test writes to real FAT32 and
exFAT images.

## What it saved

10,000 files on exFAT: 575 ms to open again, against 23 ms when trusting the times (2026-11-19). It
is slower on purpose.

## What we compared it with

The old rule, which looked for a missing time (0). These disks never report 0, so it never applied.

## What it can miss, and when to go back

A network disk whose name is on the list and that behaves differently. An unknown name is never
trusted.

## Where the idea came from

Our own test on disk images.

## Commits or pull requests

Commits `45685c5cb3` and `ce210dfef4`.
