---
title: "One build of the app serves every selection of crates"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "testing the app beside another crate builds in 10 s of processor time instead of 177"
---

# One build of the app serves every selection of crates

## The problem

Half of the processor time spent compiling the app went into builds from nothing, 40 to 90 s each, not
into rebuilds after an edit, about 15 s. One worktree held 39 separate builds of the app's library
where four are needed (its tests and its checks, each with and without test code), and 80 GB of build
files. Shown by comparing Cargo's records of consecutive builds: Cargo gives each library the switches
the selected crates ask for, so `-p ontology-atlas -p hardened-git` built all of the app again beside
the build that `-p ontology-atlas` had left. Selecting `act-door` did so for another reason: its tests
use a macro library themselves, and Cargo then changes how much debug information that library gets.

## What we did

The app's tests ask for every switch any crate of the workspace asks for, and the debug information of
macro libraries is stated (`src-tauri/Cargo.toml`). A test compares Cargo's plan for the app alone
with the one for the whole workspace and names what differs
(`src-tauri/crates/confined-files/tests/one_build_of_the_app.rs`, 0.5 s).

## What it saved

Building the tests of the app with one more crate, right after those of the app alone, on an 18-core Mac
in use, one run each (2026-12-24):

| Added crate | Before | After |
|---|---|---|
| `act-door` | 177 s | 10 s |
| `hardened-git` | 102 s | 6 s |
| `vault-index` | 116 s | 25 s |

Over the 96 selections of one crate, one crate with the app, the app and everything, Cargo's plans for
the tests of our 276 targets held 980 separate builds and now hold 630. The app's test library had six and has one.

## What we compared it with

A generated crate that names every shared switch, refused earlier for its 250 lines. Cargo's own setting
for this is not in the stable release. Splitting the app into crates helps edits, not this.

## What it can miss, and when to go back

A selection without the app still builds small crates several times. A shipped call to a function that
only tests may use now fails first in a build without tests, as it did for three crates before. The build that ships takes no test
switch and stays its own. When Cargo's setting is stable, it replaces the list and the test.

## Where the idea came from

Cargo, [how features are joined](https://doc.rust-lang.org/cargo/reference/resolver.html#features) and
[build dependencies](https://doc.rust-lang.org/cargo/reference/profiles.html#build-dependencies).

## Commits or pull requests

The commit that adds this file.
