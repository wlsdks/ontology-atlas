---
title: "A small change builds the Windows tests with the stored libraries"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "34 to 38 s less test build on each Windows machine when a change selects few crates"
---

# A small change builds the Windows tests with the stored libraries

## The problem

CI tests only the crates a change can affect and starts from the libraries `main` stored. Yet a change
that selected one to four crates compiled up to 42 outside libraries again, even when it found
`main`'s exact store. Cargo switches on in a library only what the selected crates ask for. Fewer crates
ask for less, and that is another build of the library.

## What we did

The app is in nearly every selection. It now names three more libraries for its tests alone (`flate2`,
`once_cell` and one switch of `tokio`), so that alone it asks for what the full selection asks for
(`[dev-dependencies]` in `src-tauri/Cargo.toml`). The app we ship is built as before: its list of
libraries and switches is the same line for line.

## What it saved

The test build of the app alone, before and after on the same machine, in run 51488982137 on 24 December
2026: 203 and 169 s, 227 and 190 s, 221 and 183 s. Outside libraries compiled: 39, then 15. The full
selection does not change.

## What we compared it with

A generated crate that names the shared switches of every library (cargo-hakari): 250 lines to renew with
every lockfile. A crate of our own for the same: 85 lines, and the crate rules would need an exception.
Cargo's own setting for this is not in the stable release.

## What it can miss, and when to go back

Fifteen libraries, `tower` and those above it, were still compiled again when this was measured. The
switches named in `one-build-of-the-app.md` came later; Cargo's plans now show none, and that has not been
timed on the Windows machines. A test there reports a new difference. A change that selects
a crate without the app gains nothing. The macOS job selects crates the same way and is not measured.

## Where the idea came from

Cargo, [how features are joined](https://doc.rust-lang.org/cargo/reference/resolver.html#features);
[cargo-hakari](https://docs.rs/cargo-hakari), which was tried and is not used.

## Commits or pull requests

The commit that adds this file.
