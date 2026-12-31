---
title: "A cleanup plan judges worktrees side by side"
doc_type: improvement
status: current
area: git
date: 2026-12-31
result: "The plan for seven worktrees: 4,656 to 970 ms, and the screen no longer asks three times at once"
---

# A cleanup plan judges worktrees side by side

## The problem

Clean up looks at every worktree before it says what may go: Git compares all its files, and Atlas walks
its folders for secrets. It did so for one worktree after another, and asked Git twice about the same one.
The screen also asked for a new plan each time one of its parts arrived, so three plans were made at the
same moment and only the last was used: 11.3 s in the app.

## What we did

Six worktrees are judged at once, and Git is asked about each one's files once for one verdict
(`src-tauri/crates/worktree-cleanup/src/cleanup/plan.rs`). The screen waits for the running plan before it
asks for the next, and skips the asks in between
(`src/views/this-computer/ui/clean-up/use-cleanup-plan.ts`). The check right before anything is deleted
reads everything again, as before.

The page also asked once before the disk had answered and again ten milliseconds later, and dropped the
first answer because a second was on its way. It now waits for the disk, and shows a first answer even when
a newer one is being made: the plan stood at 1.1 s in the app, where it took two rounds before.

## What it saved

A copy of this repository with 27,553 commits, on the owner's Mac while other work ran. The old and the
new program ran one after the other over the same files, and their full answers were compared.

| | Before | After |
|---|---|---|
| First plan, seven worktrees | 4,656 ms | 970 ms |
| Second plan | 3,014 ms | 1,275 ms |
| Processor time of both | 13.5 s | 9.9 s |

One run each. The verdicts were the same.

## What we compared it with

Keeping a plan for a while: a file written meanwhile would be missed, and this plan says what may be
deleted.

## What it can miss, and when to go back

The slowest single worktree sets the time: Git needed 0.7 s for one of them. With many large worktrees the
disk is busier for a shorter time.

## Where the idea came from

The count of Git programs in one plan, which showed the same question twice.

## Commits or pull requests

The commit that adds this file.
