---
title: "A test costs what it proves"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "agent hook tests from 41–53 s to 11–15 s, push hook tests from 43 s to 14 s"
---

# A test costs what it proves

## The problem

Some tests took time for things they do not judge. Two contracts listed the build output, 148,000
entries here, to read a few thousand sources. Others repeated one expensive step per case. 23 files
failed for a person whose Git signs commits or colours its output.

## What we did

Tests ask Git for the files (`tests/helpers/repository-files.ts`), decode a shared picture once and
run hooks four at a time. Test repositories read one Git configuration (`scripts/lib/test-git/`).
`unit-test-load-safety.contract.test.ts` refuses a walk over build output.

## What it saved

Seconds on the clock, then processor seconds. Old and new ran in turn on one Mac at a load of 25 to
56, two rounds each, the push hook one. No case was lost.

| Test | Before | After |
|---|---|---|
| Agent hooks | 41–53, 28 | 11–15, 19 |
| Mascot poses | 42–44, 20 | 16–23, 11 |
| Push hook | 43, 25 | 14, 24 |
| Mascot sheets | 16–17, 17 | 8–9, 11.5 |
| Unread fixtures | 12–17, 5.6 | 4–7, 2.8 |
| Release facts | 9, 7 | 3, 2.5 |
| Vault path audit | 3.3, 9.3 | 1, 1 |

One Rust test now reads 400 notes, not 20,000: 28.1 s inside the whole run, 0.19 s alone, so the two
were measured differently.

## What we compared it with

Skipping `target` by name, which also hid a source folder of that name. Testing fewer Rust crates
again after a commit: of 619 summed test seconds in the ten crates that count every file as input,
only 16 are in crates that could safely count fewer.

## What it can miss, and when to go back

A walk whose folder the gate cannot tell must be listed by hand. Three waits in Rust tests are still
open. The other slow Rust and page tests try a crash at every instant, start real Git or compute map
frames, which is what they judge.

## Where the idea came from

Our own timing of every test. No outside source.

## Commits or pull requests

`46d98bb973`, `c1b4530e46`, `76a2048faa`, `a5b48e1cf1`, `f72720d2d1`, `141e111bfc`, `3e6d0c146e`,
`0f987ab5cc`, `8aef3dadcf`; the Rust test in `3dbb009d37`.
