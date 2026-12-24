---
title: "Deleting a fix's worktree says what is lost"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "the question names what exists nowhere else; for 138,000 files the press went from 15.8 to 10.4 s, one run each"
---

# Deleting a fix's worktree says what is lost

## The problem

Atlas lets an agent try a fix in a worktree of its own. Discard and Remove deleted that worktree without
asking Git what was in it. Work that existed nowhere else went without a word.

A third way needed no press. When the agent ended at once, the page deleted the worktree itself and said
that it "was removed". It had not looked whether anything was in it.

## What we did

Both buttons now ask one question. It names the commits no other branch holds, the uncommitted files and
those Git ignores: up to 100 of each, and a count of the rest.

After the press Atlas ends the fix's conversations and looks again. If anything changed, it deletes
nothing. The branch goes last. This is the second change behind
[the door](a-change-is-written-down-before-it-is-made.md).

The page deletes by itself only when there is nothing to name. Otherwise it says that the worktree stays,
and why.

## What it saved

Two commands became one. For a worktree of 138,000 files the press took 15.8 s, and 10.4 s after the
repairs (one run each, on one Mac). Other changes of the repository no longer wait while the files go.

## What we compared it with

Taking a turn only. That stops two changes at once, but does not see files nobody counted
([the count](only-a-change-with-no-way-back-needs-the-door.md)).

## What it can miss, and when to go back

The first version never named a commit as lost. It asked Git for commits held elsewhere, and Git counted
the worktree that was about to go. A test caught it.

A review tried 25 cases and found eight faults, now repaired. The question still called some work safe that
was not, such as a commit held only by a stash. A file saved while the deletion ran was deleted too. After
Cancel the page said it was deleting, and offered no way to delete.

The folder now gets a new name first, and only what was read is deleted. A start of a fix also gives up its
turn sooner, so that others wait less.

A second look found four more faults, now repaired. The worst came from that new order: a start cut off
before its files were written looked like an ordinary fix. The mark that a fix is starting now goes last. A
reviewer then cut a real checkout of 20,000 files 20 times, and the steps before it 24 times. No such start
could be checked or committed. Three small points came out of that and are repaired. That repairs need a look
of their own is [Cleanup's lesson](../reliability/a-cleanup-keeps-work-it-cannot-see.md).

## Where the idea came from

The sorting of all commands, which found this one.

## Commits or pull requests

`46a6efa408`, `4092bc87a8`, `4b466072a4`; the repairs: `eff9755741`, `787a7052d0`, `4ca8cfe82f`,
`c208ccbeff`; not on `main` when this was written. The cases and the times come from reports that are not in the repository. Slice S12.
