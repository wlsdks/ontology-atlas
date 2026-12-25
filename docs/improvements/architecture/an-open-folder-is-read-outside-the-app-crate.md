---
title: "Every read and write in an open folder stands in a crate of its own"
doc_type: improvement
status: current
area: architecture
date: 2026-12-25
result: "8 % of the app crate's lines left it; the build time of this crate alone was not measured"
---

# Every read and write in an open folder stands in a crate of its own

## The problem

After [the first crate left](what-asks-a-model-stands-outside-the-app-crate.md), most others still waited for
the module that knows which folders a person opened: they stand on it.

## What we did

`src-tauri/crates/granted-vault` now holds that module: 15,507 shipped lines. What it used of the app moved
first, to lower crates, or the app hands it in at launch.

**The trap.** In tests, a folder nobody opened counts as opened. `cfg(test)` chose that, and it stops at a
crate's border. One constant in its `src/grants.rs` chooses now. With it on, a release does not compile and
a debug app refuses to start.

**What went wrong:**

- A command panicked where no async runtime was at hand. Two tests caught it.
- On Windows the crate's tests stopped before the first one: they lacked the app's manifest. The
  folder panel was not the cause: without it the test program asks Windows for the same function.
- Four checks read the app's folder, so they lost sight of the moved code.

## What it saved

Rust lines of the app crate, tests included: 260,591 to 238,937. **No build time was measured for this crate
alone.** The timing and the comparison by hand used a build that also holds #5321, whose record has them: there,
an edit in the rest of the app became 4 to 7 % cheaper.

## What we compared it with

For Windows, passing the folder panel in from the app: it would have changed nothing.

## What it can miss, and when to go back

- An edit inside the crate and a build from nothing were not measured.
- On Windows 3 of 5,372 tests failed, none in moved code. One is repaired on `main`, one fails there too, and
  one also failed on a branch without this crate. The later merge of `main` was not run on Windows.

One revert takes it back until #5321 stands on it.

## Where the idea came from

Our own plan: [the app crate and its order](../../architecture/layers.md), 4.4.

## Commits or pull requests

#5320: `2d3c8170c6` (the move), `a670a62517` (the constant), `a429a259e4`, `134382211a`, `17cc59526b` (what went
wrong). Lines: `git grep -c ''` over `src-tauri/src` at `c06be11dac` and `ae2f02de67`. Windows: CI runs
51800187014, 51793495091 (`main`) and 51795873889 (the other branch).
