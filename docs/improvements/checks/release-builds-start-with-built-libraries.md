---
title: "A release build in a new worktree starts with built libraries, and may build elsewhere"
doc_type: improvement
status: current
area: process
date: 2026-12-20
result: "not measured; one local app build in a fresh worktree had pushed the load to 28 on 18 cores"
---

# A release build in a new worktree starts with built libraries, and may build elsewhere

## The problem

A local app build (`pnpm desktop:build:app:local`) in a fresh worktree compiled every outside
library again in release mode, on all 18 cores of a Mac that several sessions share. The load
reached 28 and the other sessions slowed. The worktree had been given the outside libraries
another worktree compiled, but only for debug builds. Pointing `CARGO_TARGET_DIR` at a folder that
already held a release build did not help either: Cargo succeeded, then
`scripts/packaging/build-mcp-binary.mjs` looked for the MCP program in `src-tauri/target/release`
and stopped.

## What we did

`scripts/worktrees/seed-rust-crates.mjs` now copies release libraries as well, by the same rules as
debug ones, and treats each profile (debug or release) on its own: one that is already there, has
no donor or fails leaves the other to go on. `build-mcp-binary.mjs` looks for the program in the
folder `CARGO_TARGET_DIR` names, through `cargoTargetDir` in `scripts/packaging/rust-mcp-program.mjs`.

## What it saved

Not measured. The aim is processor time, not waiting: a release build spends most of its wait
linking one program, which no copy shortens.

## What we compared it with

Leaving release out, as before, which saved no wait and cost a full compile on every core.

## What it can miss, and when to go back

The app bundle scripts that read the built app (`clean-tauri-macos-apps.mjs`,
`package-macos-dmg.mjs`, `deploy-macos-app-local.mjs`) still look in `src-tauri/target/release`, so
with `CARGO_TARGET_DIR` set they miss the built app. The signs to go back are those of the debug
copy: a build that fails on another worktree's path.

## Where the idea came from

The debug copy, [a new worktree starts with built libraries](a-new-worktree-starts-with-built-libraries.md).

## Commits or pull requests

The commits of branch `fix/seed-release-crates`.
