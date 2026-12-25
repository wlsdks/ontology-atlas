---
title: "File hashes are computed by the processor's own instructions"
doc_type: improvement
status: current
area: desktop
date: 2026-11-20
result: "from 291 to 1,898 MB a second"
---

# File hashes are computed by the processor's own instructions

## The problem

The app takes a SHA-256 hash of files to know whether they changed. Apple's processors have
instructions for exactly this. The library we used only used them with an option that we had never
switched on, so all of it ran in ordinary code.

## What we did

A newer version of the library looks for the instructions when the program runs. We moved to it and
wrote one small function, `hex_digest` in `src-tauri/crates/confined-files`, for the text form of a
hash that the new version no longer offers.

## What it saved

291 MB a second before, 1,898 MB after, on an M2 Max (2026-11-20). The hashes are the same bytes, so
everything stored before stays valid.

## What we compared it with

The old version, which has the instructions behind an option. The newer one finds them by itself
when it runs.

## What it can miss, and when to go back

On Windows with an ARM processor the library cannot detect the instructions, so it stays with
ordinary code there. Hashing is only part of a scan: reading the files can be the larger part.

## Where the idea came from

[RustCrypto sha2](https://github.com/RustCrypto/hashes), MIT or Apache-2.0.

## Commits or pull requests

Commits `a328946690` and `630355b88d`.
