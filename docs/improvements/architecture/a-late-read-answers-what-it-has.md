---
title: "A read that is late answers what it has and says what is missing"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "with one commit that cannot be opened: from 30.0 s and no answer to 5.2 s and every other row"
---

# A read that is late answers what it has and says what is missing

## The problem

Monitor asks again every few seconds what agents do in a repository. On a drive that no longer answered,
a read never came back. The page waited for it, so that part of the screen stood still until a reload,
and did not say so. An earlier slice, S01, had given each Git command ten seconds, but one read ran five
of them.

## What we did

Each of the twelve reads has a deadline, and each of its parts a share of it. A late part is told as
unknown and the rest is answered. The page keeps what it showed, says how old it is, and asks again
after a pause (`src/shared/lib/work-status/late-read.ts`). Two reads at most run for one repository,
and eight of a kind, so a dead one cannot hold up the others.

## What it saved

On one Mac, with a pipe in place of a commit's file to stand for a drive that hangs:

| | Before the shares | After |
|---|---|---|
| The board | 30.0 s, nothing | 5.2 s, every other row |
| One worktree | 15.0 s, nothing | 10.0 s, with its changed files |
| Asks in ten minutes, one slow worktree | 38 | 8 |

## What we compared it with

A deadline alone. In a sketch with 600 asks of a dead drive it held 512 threads, and no other such work
in the app could start. With the limit it held 2.

## What it can miss, and when to go back

"Before" is our own first version, which had the deadline and threw away the whole answer when one part
was late. It also let one dead repository block all others. A second review found that a late answer
could make the question before a push say 2 commits while Allow pushed 3.

The deadlines are proposals, and no real dead drive was tried.

## Where the idea came from

Our own design and three reviews. [Every wait on another program ends](../reliability/every-wait-on-a-program-ends.md)
is the same idea for Git itself.

## Commits or pull requests

Pull request #5010 (`06fc92438c`, `46f45084ac`, `224897fc41`, `99227777da`, `7446742741`, `a341650e77`) and
#4888 for S01. Figures: the S05 spec of 2026-12-24, "Revisions". Slice S05a.
