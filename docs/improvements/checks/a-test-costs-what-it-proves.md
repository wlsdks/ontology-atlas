---
title: "A test costs what it proves"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "agent hook tests from 41–53 s to 11–15 s; eight slow test files from 188 s to 83 s on GitHub, though the whole run did not get shorter"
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

On 24 December we took the slowest files of a full run, where 100 of 2,049 took 799 of 1,824 s. Much of
it was waiting for nothing: a message the case before had left on the screen, a closing motion that the
imitated browser never reports as ended, a compiler asked only for its version. Others asked every point
of a map, or started a process for each of 360 saves where every planted fault showed by save 43.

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

The push hook's whole script lane, on the 72 test files a large script change selects, started as the
hook starts it and run in turn at a load of 24 to 43: 39, 54 and 37 s before; 24, 20 and 28 s after.
A build ran beside the first two old runs, and a few old cases failed at once for want of a built
helper, so read it as about 40 %. At four files at once instead of one per core there was no clear
gain.

One Rust test now reads 400 notes, not 20,000: 28.1 s inside the whole run, 0.19 s alone, so the two
were measured differently.

The eight files of 24 December on GitHub, one run of `main` each way (51593862601, 51599705608):

| Test file | Before | After |
|---|---|---|
| Library, leaving early | 42.0 s | 22.5 s |
| Patched map | 40.9 s | 10.2 s |
| Neural map, grip | 24.8 s | 8.5 s |
| Release rehearsal | 21.4 s | 1.2 s |
| Zoom to a selection | 20.6 s | 20.0 s |
| Selection frame | 14.2 s | 13.8 s |
| Neural map, window | 12.8 s | 5.1 s |
| Organization, coming back | 11.1 s | 1.5 s |

That is 188 s, then 83 s. The whole run still did not get shorter: its three parts took 709 s in all
before and 814 s after. Machines differ more than this; a file nobody changed took 16.9 and 33.5 s.

## What we compared it with

Skipping `target` by name, which also hid a source folder of that name. Testing fewer Rust crates
again after a commit became its own change
([a crate reruns for the files it reads](a-crate-reruns-for-the-files-it-reads.md)).

## What it can miss, and when to go back

A walk whose folder the gate cannot tell must be listed by hand. Three waits in Rust tests are still
open. The other slow Rust and page tests try a crash at every instant, start real Git or compute map
frames, which is what they judge. The Library helper ends closing motions at once in 18 files, so a case
about the middle of one must ask for the real time.

## Where the idea came from

Our own timing of every test. No outside source.

## Commits or pull requests

`46d98bb973`, `c1b4530e46`, `76a2048faa`, `a5b48e1cf1`, `f72720d2d1`, `141e111bfc`, `3e6d0c146e`,
`0f987ab5cc`, `8aef3dadcf`; the Rust test in `3dbb009d37`. The eight files: #5147.
