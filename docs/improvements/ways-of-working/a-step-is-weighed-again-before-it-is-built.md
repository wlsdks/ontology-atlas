---
title: "A step of the plan is weighed again before it is built"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "one step dropped and one made smaller before any code; what the smaller one saves is not measured yet"
---

# A step of the plan is weighed again before it is built

## The problem

A plan is written before its code is known well. In ours, S32 was to move small helpers into libraries of
their own. S06 was to let the app read only what somebody looks at, by a table of who is looking.

## What we did

We read each against the code first.

**S32 was dropped.** It made no later step possible. The helpers are 1% of the app's lines, so a build
would save about as much, and four of them alone are named in 142 files. Now a helper moves when the
first step needs it.

**S06 was designed again, and then refused in part.** The design replaced the table with one open question for all screens: "tell me when one of these facts has changed". An agent that had not written it refused
that too. One question that hangs stops every screen at once, silently; today each fails alone. Nor does
it save the work.

## What it saved

Not measured.

## What we compared it with

Building the steps as written. For S06, counting showed where the work is: not in the page's questions,
which are cheap, but in one `git status` that repeats although nothing changed. It took 0.14 to
0.23 s of processor time on 14,168 files, timed by hand. For a waiting agent it runs up to
six times a minute.

So that read goes first, and each fact keeps its own timer.

## What it can miss, and when to go back

The refusal rests on reading and counting, not on a trial. If the page's questions cost more than 0.3% of a
processor core, look at the shared question again. They were measured since, at 0.37%, and it was
[refused all the same](../app-speed/a-worktree-is-read-when-something-in-it-changed.md). The design also missed two screens that ask on a timer,
and trusted a notice that can be lost.

S32 comes back if a second library has to copy a helper.

## Where the idea came from

[Reading the plan against the code](a-plan-is-read-against-the-code.md), a second time.

## Commits or pull requests

S32: `059f80e252`, in pull request #5112. S06: the outcome is in `docs/architecture/migration.md`,
"Revisions" (`805082f465`); the design and its review are not in the repository. The counts were made by hand
on the code of `a0893ac736`.
