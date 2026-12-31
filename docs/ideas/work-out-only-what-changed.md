---
title: Work out only what changed, once for all worktrees
doc_type: idea
status: draft
area: product
date: 2026-12-31
description: "Atlas keeps each answer it worked out and redoes only what an edit touches, so that the reach of a change and a coming conflict show as the agent types, for the cost of one worktree and not of ten."
---

# Work out only what changed, once for all worktrees

**In one minute.** Ten agents work in ten worktrees whose files are almost all the same, and each tool
works out the same things ten times. Atlas would work a thing out once, keep the answer beside what it was
made from, and redo it only where that changed. The gain is not a faster computer but work left undone.

## Person and moment

A person with several agents at work wants to see, as one of them saves a file, which concepts it shakes,
which tests look at them and which other task it will meet. The owner asked on 2026-12-31 what very fast
calculation at the lowest cost could make possible in Atlas. Nobody was observed.

## Problem

Atlas asks Git about a year of commits, or the lines of every cited file, anew after each start. After the
repairs of 2026-12-31 five such reads still take 0.3 to 1.1 s in a repository of 27,553 commits
([year](../improvements/app-speed/a-year-of-commits-compares-only-what-counts.md),
[plan](../improvements/app-speed/a-cleanup-plan-judges-worktrees-side-by-side.md),
[dates](../improvements/app-speed/history-is-asked-about-few-paths-at-a-time.md),
[lines](../improvements/app-speed/cited-lines-are-counted-with-few-git-runs.md),
[document](../improvements/app-speed/a-file-nobody-touched-is-cleared-of-secrets-at-once.md)). The owner's
goal is 200 ms. Markdown is not the slow part: the 124 files of our own map were read in 1.6 ms,
from files the system held in memory and without parsing them.

## Idea

1. **Go on from where the last read stood.** Keep the last commit read and read only what came after. Kafka's
   readers keep their place in a log this way.
2. **Redo only what an edit touches.** Each answer keeps the names and content hashes of what it was made
   from. Salsa, the engine under rust-analyzer, works so.
3. **Same content, same answer, in every worktree.** Build tools such as Bazel share results by content.

What a person would see first: the reach of a change on the map as it is saved, and a coming conflict of
two tasks before they are merged. Sharing test results is the largest saving and the most dangerous, since
a test wrongly skipped is trusted; it stays with [only the tests that matter](only-the-tests-that-matter.md)
and [build once across worktrees](build-once-across-worktrees.md).

Every kept answer is a copy that can be deleted and made again. The files and Git stay the truth
(`docs/records/decisions/2026-11-19-derived-vault-index-183a2c12-8614-46f8-958b-b9b214ae43b0.md`).

## What is new

The mechanisms are old. New would be their object: concepts, reasons and tasks of several agents, which only
a tool with the map can name. Today Atlas tells which tasks change the same file or concept, not whether
they will conflict.

Git has one such helper already: a summary of which files each commit changed
(`git commit-graph write --changed-paths`). A quick look on a copy of this repository, same answers:

| Question | Without | With |
|---|---|---|
| History of one file, median of three | 72 ms | 19 ms |
| Last commit of 40 files, one run | 819 ms | 510 ms |
| Commits of a year, median of three | 159 ms | 157 ms |

It took 2 s and 3 MB. The runs with it came second, so some of the gain may be a warm cache. It writes into
the person's Git folder, which needs a decision of its own.

## What would prove it wrong

Build the first step for Review's dates and counted lines alone. Drop the idea if, after one new commit, the
second start does not answer within 200 ms, if any answer differs from a full read, or if ten worktrees cost
more than twice the processor time of one.

## Sources

Read on 2026-12-31: [Salsa overview](https://salsa-rs.github.io/salsa/overview.html);
[Git's changed paths, the first patches](https://lore.kernel.org/git/72a2bbf6765a1e99a3a23372f801099a07fe11a5.1576879520.git.gitgitgadget@gmail.com/),
both as told by a search and not read whole. Kafka and Bazel are named from general knowledge.
