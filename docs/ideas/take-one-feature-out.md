---
title: Take one feature out, to learn what holds it
doc_type: idea
status: draft
area: architecture
date: 2027-01-01
description: "Before each release an agent takes one feature out in a throwaway worktree, and we count the places no check would have named."
---

# Take one feature out, to learn what holds it

## Person and moment

The owner says of a feature: we no longer want it. An agent takes it out, every check is green, and a part
of it stays: a notice sent from the closed window, eleven words in four languages, a stored choice. Nobody
sees it until the next person trips over it. All three came up on 2027-01-01, when three features were taken
out as a trial ([post](../experiments/2027-01-01-adding-and-taking-out-real-features.md)).

## Problem

We judge the structure by how features should be added. None of the 74 feature pull requests merged after
2026-12-27 came in by that way. What removal costs was never measured on a feature that had been built for use, and
reading history does not tell it: in 33 past removals, commits and imports together named 26% of the code
files that had to be edited.

## Idea

A drill, as a fire drill is one. It has three steps, all in a throwaway worktree:

1. **Take out.** An agent gets one sentence that names a feature as a person would, and removes it whole.
2. **Put back.** A script puts each edited place back alone and runs the checks. A place that comes back with
   no check failing is **silent**: had the agent missed it, nobody would know.
3. **Mend the host, not the feature.** The screen or module with the most silent or woven places is what the
   next repair is about.

Three numbers are kept for each drill: places outside the feature's own files, silent places, and the
agent's minutes. Nothing of the drill is merged.

Start values, two features of the Work screen: 25 places outside their files, 4 and 5 minutes. 15 were
silent; three of these are tests the trial did not run and one is a comment, which leaves 11 (44%).

## What is new

A study of 2008 named cutting each concern out as the true measure of how scattered it is, and found it too
laborious by hand. One small project runs its tests with each plug-in removed, pass or fail. We found nobody
who removes the features of an app in turn, and nobody who puts the pieces back to see which a check would
miss ([research](../research/2027-01-01-adding-and-removing-features.md)). An agent does the laborious part
in minutes now. A few searches are weak proof that nobody has done it.

## What would prove it wrong

Run it before the next five releases, on a feature drawn by lot from those of the last 30 days. Drop it when
one of these holds:

- silent places stay above 30% after the two checks below are in place;
- two agents who take out the same feature differ in more than a third of the places, so the count says more
  about the agent than about the code;
- no drill leads to a repair.

The two checks it asked for stand since 2027-01-01. A word no code reads was already refused, by
`unread-message-keys`, but a name put together at run time excused every word of its part of the catalogue: this
idea first called that check missing. It now reads what the type of such a name can be, and names ten of the
eleven words that a removal had left. A listed feature's words are read by nobody outside its folder
(`feature-list.contract.test.ts`); the one screen that did has its own words.

## Where it stands

`pnpm removal:drill` does the second step, and `--pick` draws the feature. The first drill ran on 2027-01-01: the
feature drawn was the search for screens in Command-K, and two agents took it out separately.

| | Recent work, by hand | The same, after the repairs | First drawn feature | Limit |
|---|---|---|---|---|
| Silent, of the places a check could judge | 7 of 12 (58%) | 6 of 12 (50%) | 2 of 12 (17%) | 30% |
| Files the two agents disagree on | not measured | not measured | 4 of 33 (12%) | a third |

One of the two silent places of the drawn feature is measured data, which the command no longer judges.
[The post](../experiments/2027-01-01-first-removal-drill.md) has the rest.

The limit is neither kept nor broken: one removal is under it and one over. The repairs moved the one that was
measured before and after by a single place, so they are not what makes the difference; where a feature sits is. The
Work screen and the staged pictures of the website hold all six that stay silent. The next four drills decide.

Two findings shape them:

- All four files that one agent missed are prose or a browser test, the places the command lists as not judged. Whoever
  takes a feature out reads that list, and runs the browser tests that touch the screen.
- The silent place is a callback that a hook still returns and nobody reads. Neither knip nor the types see it. One
  case is no reason for a check; a second one is.
