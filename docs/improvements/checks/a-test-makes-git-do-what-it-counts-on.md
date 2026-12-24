---
title: "A test brings about what it expects Git to do"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "with Git 2.56.1 the test failed 5 of 5 times before, and passed 20 of 20 after"
---

# A test brings about what it expects Git to do

## The problem

A test shows that a commit Atlas makes starts none of the repository's own hooks, and that a person's
commit does. It counted on one hook that Git runs when it writes its index. Git 2.54 writes the index with
every commit. Git 2.56 does so only when it has to. CI's macOS machines moved to 2.56.1, the test failed
in three runs of three, and no pull request with Rust in it could merge. Nobody had changed the code.

## What we did

The test now changes the time of a file before each commit, so that every version of Git has a reason to
write the index (`src-tauri/crates/hardened-git/tests/hostile_repositories.rs`). Only the test changed.

## What it saved

On 2026-12-24, with Git 2.56.1 built from source: 5 failures of 5 before, 20 passes of 20 after. With
2.54.0 it passed 10 of 10.

## What we compared it with

Expecting the hook only from older versions, or holding CI at one version of Git. The commit names
neither. Both would have left the first half of the test weak.

## What it can miss, and when to go back

That first half had a gap of its own. "Atlas's commit starts no hook" had passed on the new Git also because
there was no reason to start one. A test that nothing happens has to make sure that it could have.

Other tests may lean on such habits of Git; this change did not look for them. When a test fails
everywhere at once without a change of ours, look first at what the machine was given.

## Where the idea came from

The failure itself. [Tests that ignore your own Git settings](rust-tests-ignore-your-own-git-settings.md)
are the same lesson for settings.

## Commits or pull requests

`7649c98923`, in pull requests #5070 and #5056, neither merged when this was written.
