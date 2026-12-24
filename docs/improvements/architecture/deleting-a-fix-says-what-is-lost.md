---
title: "Deleting a fix's worktree says what is lost"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; the question names the commits and files that exist nowhere else"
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

Not measured. Two commands became one.

## What we compared it with

Taking a turn only. That stops two changes at once, but does not see files nobody counted
([the count](only-a-change-with-no-way-back-needs-the-door.md)).

## What it can miss, and when to go back

The first version never named a commit as lost. It asked Git for commits held elsewhere, and Git counted
the worktree that was about to go. A test caught it.

We planted 24 faults, and the tests caught 22 at first. One showed a weak test, now stronger. The other
showed a check that did nothing, now gone.

A review was running when this was written. **Its result is not known yet.** Nobody had looked at the
question on the screen. The time to look through a worktree with many files was not measured.

## Where the idea came from

The sorting of all commands, which found this one.

## Commits or pull requests

`46a6efa408`, `4092bc87a8`, `4b466072a4`, not on `main` when this was written. The planted faults come from the
builder's report, which is not in the repository. Slice S12.
