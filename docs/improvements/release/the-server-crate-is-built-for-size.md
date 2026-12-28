---
title: "The agents' program is built for size where speed does not suffer"
doc_type: improvement
status: current
area: release
date: 2026-12-24
result: "19,182,896 bytes to 18,605,520 on macOS arm64; on 29 December 19.6 MiB to 18.1, the first answer of a session 35 ms later"
---

# The agents' program is built for size where speed does not suffer

## The problem

The program that agents talk to may be 20 MiB. On 24 December about twenty branches were joined, and
on Linux it was over by less than 0.05 MiB. The branches only finished what had built up: since the
limit was set on 29 November the crates it is made of went from 74,648 to 98,588 lines of code, and the
branches brought 745 of them.

## What we did

The `mcp-server` crate reads a request, calls the crate that does the work and writes the answer. Rust
now builds that one crate for size (`[profile.release.package.mcp-server]` in `src-tauri/Cargo.toml`).
The crates that search, hash, parse and compile the map are still built for speed. The app does not
contain this crate.

## What it saved

577,376 bytes, or 0.55 MiB, on an M5 Pro in use, both programs from the same commit. Processor time per
call in a made-up folder of 10,000 files, the mean of five runs of each program by turns, 200 calls a
run (10 for the last row):

| Call | Before | After |
|---|---|---|
| `list_concepts` | 13.9 ms | 12.8 ms |
| `query_ontology` health | 45.0 ms | 45.4 ms |
| `validate_vault` | 48.6 ms | 47.8 ms |

Runs of one program differ by more than these pairs do. The size on Linux was not measured here.

## 29 December: the crates behind it as well

The first program that carries tickets was 21.3 MiB on Linux and held a release. It had grown from 18.2
to 19.6 MiB on a Mac, because a ticket that names a concept reads the map the way the app does: 24
libraries came in, and our own new crates are a third of the growth.

The shipping build of this program now reads `src-tauri/crates/mcp-server/release-size.toml`, which
builds 21 of our crates for size. The app shares most of them and keeps them built for speed, since only
this build is given the file. On the same Mac the program is 18.1 MiB, below where it began. Processor time in a folder
of 10,000 made-up files, two runs of each by turns, read in steps of 10 ms:

| Call | Before | After |
|---|---|---|
| `get_concepts`, the first of a session | 560, 570 ms | 600, 600 ms |
| `get_concepts`, again | 20, 10 ms | 10, 20 ms |
| `find_backlinks` | 20, 20 ms | 20, 20 ms |
| Search for a phrase | 400, 380 ms | 390, 440 ms |

So the first answer of a session comes about 35 ms later. The better answer is to read less: a ticket
needs which files a concept names, and `folder-answers` brings all of what the app shows of a folder.

## What we compared it with

Building everything for size was refused in August, because it halves the speed of hashing. That still
holds, and the hashing crate is not touched. One waste stays: `tree-sitter` brings every Unicode table of
`regex` for queries we never run, and only a changed copy of that library could leave them out.

## What it can miss, and when to go back

Work moved into this crate would run slower than elsewhere; it belongs in the crate of its subject.
Cargo 1.100 forgets `strip` for a crate with its own table, and the program then grew by 1.9 MB. The
table says it again, and `pnpm mcp:program-size:check` fails without it.

## Where the idea came from

Cargo, [profile overrides](https://doc.rust-lang.org/cargo/reference/profiles.html#overrides).

## Commits or pull requests

Pull request 5050.
