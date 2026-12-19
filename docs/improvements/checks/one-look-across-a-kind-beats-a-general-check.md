---
title: "One look across a whole kind of defect beats a general check"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "general checks stopped 5 of 28 past defects, none of 9 kept aside; the look itself found five live ones"
---

# One look across a whole kind of defect beats a general check

## The problem

The same kinds of defect came back in new places: two copies of one rule that disagree, a screen that
shows old text, a name that does not fit. Each fix tested only its own place. We wanted to know whether
one general check per kind, built from past defects, would stop the next one.

## What we did

We built one check for each of the three kinds. Before building, we fixed what "useful" means: a third of
the past defects stopped, a third of those kept aside too, at most two false alarms, and 5 s at a commit
or 30 s on a pull request. Nine defects were kept aside, unread until the checks were finished. Then we
put each past fault back into the code and ran the check.

## What it saved

Together the checks stopped 5 of 28 past defects and none of the 9 kept aside, so they are not useful by
our own measure. Building them was: to write a check, someone had to look at every place of one kind at
once, and that look found five live defects. Four are fixed; the fifth, two rules for what a domain
holds, is decided but not built: every level down counts, on every screen, and a file that states its
own domain outranks another file that lists it.

So we do this now: when a kind of defect returns, one person looks once across every place of that kind,
fixes what is wrong, and gives each fix its own small test. Two of the three checks stay because they are
quick; [the slow one went](every-screen-is-held-against-a-new-start.md).

## What we compared it with

The small test each fix already brings. It never found a defect in another place, but it costs under a
second.

## What it can miss, and when to go back

We tried three kinds on one code base, and the same agent built and measured the checks. A kind with one
exact rule may do better. Measure the next one the same way before keeping it.

## Where the idea came from

Putting old faults back to judge a test is known as mutation testing. Keeping some cases aside is common
when judging a prediction. We used no tool and no outside text.

## Commits or pull requests

Commits `50bafe78ad`, `15b402d1c0` and `e5e6d4cc7e`.
