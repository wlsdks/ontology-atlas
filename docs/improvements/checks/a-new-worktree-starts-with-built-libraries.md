---
title: "A new worktree starts with the outside libraries another one compiled"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "a third less processor time for the first whole Rust test build"
---

# A new worktree starts with the outside libraries another one compiled

## The problem

Agents make worktrees (extra working copies of the repository) by the dozen. Each compiled every
outside library again before it reached our own code.

## What we did

When `git worktree add` makes a folder, a Git hook runs `scripts/worktrees/seed-rust-crates.mjs`. It
copies the compiled outside libraries from the worktree that has the most of them and the same
compiler. On this disk such a copy takes no space until one side changes. Since 2026-12-24 each
library's folder is cloned in one call, not file by file, because the old way
[flooded the Mac's file notices](the-mac-s-file-notices-fell-behind.md). Our own code is never
copied. Cargo's own locks are held while the other worktree is read.

## What it saved

The whole test build, three alternated pairs on a busy 18-core Mac (load 15 to 54, 2026-12-19):
processor time 633, 596 and 660 s from empty, 411, 432 and 459 s with the copy. The wait was 110, 211
and 134 s, then 60, 57 and 172 s, so other work can still hide the gain. The copy took 3 to 5 s,
once 13 s, file by file. Cloned by folder on 2026-12-24, 445 libraries took 0.4 s where the old way took
3.9 s.

## What we compared it with

Copying the whole build folder: Cargo judges our own code by file times, said there was nothing to
build and ran the other worktree's code. One shared folder for all, where branches can use each
other's output. Release builds were left out at first, for saving processor time and no waiting;
[a later change](release-builds-start-with-built-libraries.md) copies them too.

## What it can miss, and when to go back

A build script that writes its folder's address into its output in a form we do not see. A build that
fails on a path of another worktree is the sign: delete `src-tauri/target` and set
`OATLAS_SEED_WORKTREES=0`. `pnpm worktrees:prove-seeding` repeats the proof, with a fault planted in
the other worktree. Not measured on an idle machine or an Intel Mac.

## Where the idea came from

[Next.js](https://nextjs.org/docs/app/api-reference/config/next-config-js/turbopackSeedCacheFromWorktree)
fills a worktree's cache from another, and [mbx](https://github.com/jdx/mr-boxington) (MIT) reuses
Cargo's output across worktrees. No code was taken. Why our own code stays out: Cargo issues
[16642](https://github.com/rust-lang/cargo/issues/16642) and
[17312](https://github.com/rust-lang/cargo/issues/17312).

## Commits or pull requests

The commits of branch `feat/seeded-worktrees`, up to `f33b5489eb`. The clone by folder: `aa3e632402`.
