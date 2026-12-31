---
title: "Dates from Git are carried from one commit to the next"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "the first look after a new commit went from 1,274 to 33 ms"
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
the old answer stands. Where a merge wrote something neither side had, or took a file away, we do not
guess: that path is asked by itself. The rule is `src-tauri/crates/carried-history`, which knows nothing of Atlas.

When the app closes, the answers stay in the folder's index (`src-tauri/crates/vault-index/src/kept_history.rs`),
about 110 KB here, and the next start begins from them. Each folder keeps only its own notes and the code
they cite, so deleting its index leaves nothing of it in a neighbour's.

The commits at which descriptions were last checked are kept beside the dates. All of them
are compared with the current one in one run of Git for up to 32, and the answer is kept until the
history changes (`src-tauri/crates/document-recheck/src/evidence/checked_code.rs`).

## What it saved

Release build, 436 paths, one Mac, other work running, 31 December 2026; the middle of three runs:

| Merges since the last look | Everything read | Carried | Less | After a restart |
|---|---|---|---|---|
| 1 | 1,274 ms | 33 ms | 97 % | 28 ms |
| 3 | 1,271 ms | 140 ms | 89 % | 137 ms |
| 5 | 1,294 ms | 142 ms | 89 % | 140 ms |
| 25 | 1,289 ms | 88 ms | 93 % | 85 ms |
| 100 | 1,296 ms | 385 ms | 70 % | 376 ms |

Three and five merges back lies one note whose conflict a merge resolved; asking for it anew is most of
that time. In no run did an answer differ from the whole read. A question repeated in the server took 1,030 ms before and 118 ms after the
answers were first kept (pull request 1807, September 2026).

Comparing 60 commits, spread over the last 6,000 of this repository, took 1.35 to 1.41 s with one run
each and 0.38 to 0.39 s in two runs (2026-12-31, three tries, Git alone). The first form asked on every
refresh; the kept one asks once for each new commit.

## What we compared it with

- The newest commit that names a path wins: fast, and wrong in 522 of 33,744 dates, because Git skips a
  side of a merge whose content did not survive. Dropped.
- `git last-modified`, Git's own new command: 3.4 s.
- The same idea for the year of commits on the Git screen: 214 to 27 ms, 87 %. Under the 90 % we asked
  of this work, so not built.

## What it can miss, and when to go back

The whole read asks for 32 paths at a time, and Git may then answer for one of them by way of a side
that only its neighbours need. Where both sides of a merge had changed a file and one was taken, the
carried date is the one Git gives for that file alone, and the whole read may name another. It also
sees past the 3,000 commits the whole read ends at. An independent review built such histories by hand;
in this repository we found none.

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
