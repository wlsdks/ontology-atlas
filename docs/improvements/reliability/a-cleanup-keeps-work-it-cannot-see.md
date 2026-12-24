---
title: "Cleanup keeps a worktree whose work it cannot see"
doc_type: improvement
status: current
area: desktop
date: 2026-12-24
result: "not measured; two ways to lose work are closed, and a second look found four faults that the repairs had made"
---

# Cleanup keeps a worktree whose work it cannot see

## The problem

Cleanup removes worktrees whose work is merged. While it moved behind
[the door](../architecture/a-change-is-written-down-before-it-is-made.md), a review tried it on real
repositories. In two cases it removed work that nobody had committed. Both were older than the move:

- another worktree stood inside the one removed;
- Git was in the middle of a rebase and had set work aside.

## What we did

Such a worktree now stays, and the row says why. So does one that Atlas could not look through.

The review had five smaller findings: the look before a removal was too early, and some answers said more
than Atlas knew. Each worktree is now judged alone, and once more right before Git deletes it
(`src-tauri/src/work_status/cleanup/`).

## What it saved

Not measured. With 12 small worktrees, 1.0 s passed between the look and the first removal, and more with
each worktree. Between the last look and the removal it is now about 0.08 s, both slowed by the probe.

## What we compared it with

Trusting the first review. The same reviewer looked again at the repairs. All seven findings were closed,
and **the repairs had made four new faults**:

- One sentence told a person to delete a folder by hand, though it held a file nobody had committed.
- An answer said that a folder was left half removed, when Git had removed nothing.
- One stray file stopped Cleanup for the whole repository.
- One reason named the wrong cause.

The first could have cost work again. No test had failed, because the fault was in what a person would do
next. So the second look was worth as much as the first: repairs are new code.

## What it can miss, and when to go back

Work that arrives after the last look can still be lost. Edits that Git was told to ignore are not seen.
Cleanup is not built on Windows.

Look again if a kept worktree gives a reason that is not true.

## Where the idea came from

A review with real repositories in place of a reading.

## Commits or pull requests

`547445dee0`, `c0d63d8094`, `85216fc209`, `05d71b492a`; the four new faults: `5da7ead036`, on another branch. None
was on `main` when this was written. Times and findings come from two review reports that are not in the
repository. Slice S10, part C.
