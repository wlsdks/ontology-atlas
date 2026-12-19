---
title: "The release program is linked the slow way, because size became the limit"
doc_type: improvement
status: current
area: release
date: 2026-12-14
result: "18,074,976 bytes in place of 19,244,032, for about 35 s more build time"
---

# The release program is linked the slow way, because size became the limit

## The problem

Rust can optimise across all parts of a program at the end of a build. The full form is slow. The
"thin" form is faster and leaves a slightly larger program.

## What we did

In August we switched on the full form. In November we moved to thin to save time. In December the
program for agents came to its limit of 20 MiB, and we went back to full. The setting is one line in
`src-tauri/Cargo.toml`, with its reason beside it.

## What it saved

First switch (2026-08-24): program 27.5, then 22.4 MB. Full against thin (2026-11-18, M2 Max, shared
machine): 247.8 and 212.3 s for a clean build, thin 1.71 % larger, speed equal within the noise of
seven runs. Agents' program (2026-12-14): 19,244,032 bytes thin, 18,074,976 full.

## What we compared it with

Also `panic = "abort"`, refused: 1.7 MB smaller, but one fault in one command would then end the
whole app. Optimising for size, refused: 1.5 MB, with a loss of speed nobody had measured.

## What it can miss, and when to go back

If the full form ever costs minutes and not seconds, measure again and weigh the limit itself.

## Where the idea came from

Cargo, [profile settings](https://doc.rust-lang.org/cargo/reference/profiles.html#lto).

## Commits or pull requests

Pull request 1231; commits `a72b507c2d` and `8be7963f7d`.
