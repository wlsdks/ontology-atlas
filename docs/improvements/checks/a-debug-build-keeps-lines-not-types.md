---
title: "Development builds keep line numbers and leave out what only a debugger reads"
doc_type: improvement
status: current
area: desktop
date: 2026-12-19
result: "one build leaves 2,545 MB in place of 3,187"
---

# Development builds keep line numbers and leave out what only a debugger reads

## The problem

Every worktree keeps a build folder of many gigabytes, and each build after an edit rewrote over a
gigabyte. Much of it was facts only a debugger reads.

## What we did

`[profile.dev]` in `src-tauri/Cargo.toml` has `debug = "line-tables-only"`, for local builds, tests
and CI alike. A crash report still names the function, the file and the line.
`CARGO_PROFILE_DEV_DEBUG=full cargo build` gives one build with everything.

## What it saved

What one build of the program leaves went from 3,187 to 2,545 MB. A touched `src/lib.rs` rewrites
1,213 and then 798 MB for the library, 1,651 and 1,218 MB for the program, 691 and 673 MB for its
tests. Time did not change: 2.9 to 5.0 s and 2.8 to 3.9 s for the library, four alternated runs each
on a busy Mac (2026-12-19). CI already had this setting.

## What we compared it with

Full debug information, the default. None at all, which takes the lines out of a failed test's
report.

## What it can miss, and when to go back

Nothing a test reads. A debugger shows no variable until a full build is asked for.

## Where the idea came from

Cargo, [profile settings](https://doc.rust-lang.org/cargo/reference/profiles.html#debug).

## Commits or pull requests

Commit `9f7942cbcb`.
