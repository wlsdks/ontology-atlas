---
title: "A pull request compiles the crates it changed, not all of ours"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "building the helper programs after a small Rust change: 11 s instead of 56 to 65 on one Mac"
---

# A pull request compiles the crates it changed, not all of ours

## The problem

The tests start a few Rust programs, which a pull request builds when it changed what they are made of.
Five of eight ordinary pull requests of 24 December 2026 did, for 161 to 235 s each. Outside libraries
came from a cache. Our own 38 crates never did: with the libraries in place, two pull requests of 25
December still took 99 and 131 s, whatever they had changed.

Two things caused it. The cache action drops our own crates on purpose. And Cargo asks a file's time
whether it changed, while a checkout gives every file the time of the checkout, so all of them look new.

## What we did

- Main's run keeps our crates as it compiled them, with the commit they were compiled from.
- A pull request that has to build restores the newest entry and asks Git which files differ from that
  commit. `scripts/ci/date-unchanged-files.mjs` gives those the present time and all others an old one.
- Cargo then compiles the crates that differ and those that use them.

Main never starts from such an entry, and neither does the full run before a release: they compile all
of our crates from their sources. So a mistake in this step could reach one pull request's own programs
and nothing after it.

## What it saved

**Measured** on one Mac with four jobs, seconds for one build, other work running beside it:

| Edit in | All of ours | Only what differs | Crates compiled |
|---|---|---|---|
| `folder-views` | 56 | 11 | 3 of 39 |
| `open-folder` | 65 | 11 | 4 of 39 |
| `vault-document`, which most others use | 78 | 55 | 25 of 39 |

After each edit all seven programs of the two builds were the same, byte for byte, and at least one of
them differed from the program before the edit. Not measured on GitHub yet.

## What the review found

The first version left a changed file at the time of the checkout. If main saved its build between a pull
request's checkout and its restore, about 20 s, Cargo took the changed file for the older one and kept
main's program: the reviewer showed it with a small crate. Changed files now get the present time, and
when there is no commit to compare with, all files do.

## What we compared it with

- Cargo can compare contents instead of times (`-Z checksum-freshness`), but only as an unstable option
  in 1.100. Turning unstable options on also changes how some libraries build themselves.
- Building on main after every merge that changes a crate: it costs about as much as it saves.

## What it can miss, and when to go back

A change to a crate that most others use still compiles most of them. The entry weighs about 65 MB and
main writes one when a program changed; GitHub removes the entries used longest ago when all caches pass
10 GB. Go back if a pull request's program ever behaves differently from main's for the same sources.

## Where the idea came from

Cargo's own rule about file times
([fingerprints](https://doc.rust-lang.org/nightly/nightly-rustc/cargo/core/compiler/fingerprint/index.html)),
and our measurement above.

## Commits or pull requests

Branch `perf/only-changed-crates-compile`. Runs with 99 and 131 s: `feat/organization-rules` and
`fix/what-main-fails`, 24 December 2026, 19:15 UTC.
