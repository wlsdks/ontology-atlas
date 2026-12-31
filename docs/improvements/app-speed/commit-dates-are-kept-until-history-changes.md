---
title: "Dates from Git are carried from one commit to the next"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "the first look after a new commit went from 1,301 to 63 ms"
---

# Dates from Git are carried from one commit to the next

## The problem

Atlas shows when each note and each cited file last changed. Git answers by walking back through up to
3,000 commits. Since September the answers were kept while the history stood still, so a save asked
nothing. But each new commit threw all of them away, and so did closing the app. With 436 paths of this
repository the walk takes 1.2 to 1.5 seconds, and agents commit many times an hour.

## What we did

After a new commit only the commits in between are read, in one `git log`. For each path we follow the
same way through merges that Git follows, and so know whether its last change is one of them. If it is not,
the old answer stands. Where a merge wrote something neither side had, we do not guess: that path is
asked by itself. The rule is `src-tauri/crates/carried-history`, which knows nothing of Atlas.

When the app closes, the answers stay in the folder's index (`src-tauri/crates/vault-index/src/kept_history.rs`),
about 110 KB here, and the next start begins from them.

## What it saved

Release build, 436 paths, one Mac, other work running, 31 December 2026; one run for each row:

| Merges since the last look | Everything read | Carried | Less | After a restart |
|---|---|---|---|---|
| 1 | 1,301 ms | 63 ms | 95 % | 31 ms |
| 3 | 1,473 ms | 153 ms | 90 % | 146 ms |
| 25 | 1,307 ms | 103 ms | 92 % | 90 ms |
| 100 | 1,258 ms | 421 ms | 67 % | not measured |

In an earlier run 5 merges took 196 instead of 1,255 ms, 84 % less. In every run no answer differed
from the whole read. A question repeated in the server took 1,030 ms before and 118 ms after the
answers were first kept (pull request 1807, September 2026).

## What we compared it with

- The newest commit that names a path wins: fast, and wrong in 522 of 33,744 dates, because Git skips a
  side of a merge whose content did not survive. Dropped.
- `git last-modified`, Git's own new command: 3.4 s.
- The same idea for the year of commits on the Git screen: 214 to 27 ms, 87 %. Under the 90 % we asked
  of this work, so not built.

## What it can miss, and when to go back

Past 3,000 commits in between, or when a shallow clone, a graft or a replacement ref changed,
everything is read anew. A new rule for dates must raise `FORMAT` in `kept_dates/on_disk.rs`, or a
start would trust answers of the old rule. Go back if
`source-scan/tests/carries_dates.rs`, which compares made-up histories with Git, ever finds a difference.
The agents' server still reads everything after a commit.

## Where the idea came from

Incremental view maintenance in databases, and Git's own documented history simplification
([rev-list](https://git-scm.com/docs/git-rev-list)). No code was taken.

## Commits or pull requests

The first version: commits `de827ae85d` and `ad9ed4537e`, pull request 1807. The carrying: the pull request
that changed this file.
