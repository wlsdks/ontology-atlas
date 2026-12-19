---
title: "The app's Rust library is built only in the form the desktop uses"
doc_type: improvement
status: current
area: desktop
date: 2026-12-19
result: "each build after an edit writes 1.2 GB in place of 4.4"
---

# The app's Rust library is built only in the form the desktop uses

## The problem

Each build of the app's library also wrote a static and a dynamic library. Those are the forms a
phone app loads. There is no phone app, and nothing read them.

## What we did

`crate-type = ["rlib"]` in `src-tauri/Cargo.toml`. The project template had set all three.

## What it saved

After touching `src/lib.rs`, four `cargo build --lib` runs of each, alternated on a busy Mac
(2026-12-19): 5.4 to 9.9 s before, 3.8 to 5.5 s after. Each build rewrote 4.4 GB of files before and
1.2 GB after; for the whole program, 4.8 and 1.7 GB.

## What we compared it with

Keeping all three forms. A faster linker, which is not needed once there is nothing extra to link.

## What it can miss, and when to go back

A tool that loads the library from outside the program. A phone app would need both forms back.

## Where the idea came from

Tauri, [project structure](https://v2.tauri.app/start/project-structure/), and Cargo, [crate
types](https://doc.rust-lang.org/cargo/reference/cargo-targets.html#the-crate-type-field).

## Commits or pull requests

Commit `9a8ab2b671`.
