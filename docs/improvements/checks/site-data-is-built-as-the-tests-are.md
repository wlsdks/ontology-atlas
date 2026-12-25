---
title: "The map's helper program is built the way the tests are"
doc_type: improvement
status: current
area: process
date: 2026-12-26
result: "building it in a new worktree: 66 s of processor time instead of 307"
---

# The map's helper program is built the way the tests are

## The problem

`site-data` answers the map's layout and a folder's questions for the tests. It never ships. It was built with
a Cargo profile of its own family, `local`, which starts from the shipped app's settings. Each new worktree is
given the outside libraries [another one compiled](a-new-worktree-starts-with-built-libraries.md), and the
Rust tests compile the same ones, but for the other profile. So the program's build in a new worktree
compiled them again.

It was also built again for nothing. What it is built from was read from the crates' manifests, and that
included a crate only their own tests use, so an edit there threw the program away.

## What we did

- `site-data` is built with `dev`, the profile of the tests, on a computer and for the browser tests in CI.
- What only a crate's tests use no longer counts as something the program is built from.
- The name CI stores the program under now holds the profile, and the settings of `dev` when it is built with it.

One job of CI still builds it with `local`: there it is compiled
[together with the MCP server](test-programs-are-compiled-together.md), and with two profiles the crates both
use would be compiled twice. `SITE_DATA_PROFILES` in `scripts/packaging/build-site-data.mjs` says which is used where.

## What it saved

Processor time on one 18-core Mac, six jobs, one run each (2026-12-26).

| Case | `local` | `dev` |
|---|---|---|
| Built in a new worktree | 307 s | 66 s |
| After an edit of a crate below it | 2.8 s | 2.3 s |
| The 140 test files that use it, 2,204 tests | 146.7 s | 152.7 s |

All tests passed with both. A whole run of those files costs 6 s more, so the change pays after one build in a
new worktree and loses a little where nothing is built.

## What we compared it with

Keeping `local`, in the table. In [an earlier comparison](helper-programs-skip-the-shipping-link.md) the profile
without optimisation was no faster after an edit; the gain is in the first build of a worktree. The crate that
lays the map out is optimised in `dev` too, which is why the tests stay near the same time.

## What it can miss, and when to go back

- `dev` checks for numbers that overflow and `local` does not. A test can fail on a computer or in the browser
  tests for such a fault and pass in the unit tests of CI.
- `cargo test -p site-data` writes the same file. If Cargo had nothing to compile, the file gets the time of its old
  build and may be refused as too old; the build command then makes it current without compiling.
- The program is larger: 80 MB instead of 21, and 16 MB instead of 6 when packed for CI's cache.
- No test in CI measures how fast the program is. `pnpm perf:edit` times the page of a faked app, whose layouts
  this program answers, so compare its times only with others taken after this change.

Go back if the tests that use it become clearly slower than the builds they save.

## Where the idea came from

Asking which build of a library was already there. Our own measurement; no outside source.

## Commits or pull requests

The commit that adds this file.
