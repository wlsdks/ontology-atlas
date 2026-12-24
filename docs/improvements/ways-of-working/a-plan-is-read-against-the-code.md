---
title: "A plan is read against the code again before its large steps"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "one review found a circle of 19 modules and 288 of 291 old commands that no step had named"
---

# A plan is read against the code again before its large steps

## The problem

The plan for the new structure had been proved in small models and reviewed until it was accepted. More
than ten of its steps were built. Then someone who had not written it read it against the code, and found
that 19 of the 45 modules in the app crate depended on each other in one circle. The plan had them leave
one by one, which could not work.

## What we did

The question of the review was not whether the plan is sound, but whether the code is what the plan
says. A short script worked out circles from the list of links, and Git's history showed what a feature
touches.

## What it saved

What it found, before the large steps began:

- the circle, now [gone](../architecture/no-module-of-the-app-reaches-itself.md);
- 291 old commands, of which the plan named 3;
- two descriptions of Cancel that could not both be true;
- a test that asked a library for the same bytes, which the library does not promise;
- 137 features since 2026-11-20 that touched 7 areas each in the middle case, and 12 or more in the worst
  quarter.

## What we compared it with

More reviews of the text. The plan had passed them, both descriptions of Cancel included.

## What it can miss, and when to go back

We had the answer in our hands. On 2026-12-21 the plan counted 247 links and 14 pairs that needed each
other. The first committed list of links, from 03:10 KST on 2026-12-24, already holds the same circle of 19.
We counted links to forbid new ones, and never asked what they formed. The pairs were even dropped from
the check, as a new link fails anyway.

The count of features depends on how an area is drawn. Read a plan this way again after some steps, not
only before the first.

## Where the idea came from

Our own experience.

## Commits or pull requests

`cececb43cb` and `fe249a26da`, in pull request #5056, not merged when this was written; `a3bc4fa485` for
the first list. The review's scripts are not in the repository.
