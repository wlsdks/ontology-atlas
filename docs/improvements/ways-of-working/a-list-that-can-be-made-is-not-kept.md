---
title: "A list that can be made again is not kept in Git"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "one file that 166 commits of 36 hours rewrote is gone; its merge conflicts with it"
---

# A list that can be made again is not kept in Git

## The problem

The file `INDEX.md` of `docs/improvements/` held one line for every improvement. A command wrote it from the files
beside it, and a check failed while it differed. So every branch that added an improvement changed the
same file: 166 commits did in the 36 hours before 25 December 2026, counting merges. Two branches that
added neighbouring lines met there. On that day a merge of `main` into one of our branches stopped at it,
and it was one of the reasons another session's pull request of 767 files landed late.

## What we did

The file is gone. `pnpm improvements:index` prints the same list when somebody wants it. The check that
compared the file is gone with it; the check of each improvement's own fields stays.

A command already settled the conflict by writing the file again. That still cost a merge commit and
one more CI run each time, so removing the file does more than settling it well.

## What it can miss

Nobody can open the list on GitHub any more; the folders there show the file names only.

## When to go back

If a page needs the list, build it when the page is built, not by hand in a commit.
