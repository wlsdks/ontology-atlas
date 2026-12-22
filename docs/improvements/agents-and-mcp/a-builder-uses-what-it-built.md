---
title: "An agent uses what it built before it says it is done"
doc_type: improvement
status: current
area: harness
date: 2026-12-22
result: "4 of 4 builders tried the main action twice; without the rule 1 of 9 did"
---

# An agent uses what it built before it says it is done

## The problem

We gave builders a small task with four planted faults. One was not named in the task: a second save
wrote a second record. 8 of 9 builders left it in the code, and only 1 of the 9 had saved twice to
see what happens. Tests passed each time.

## What we did

`AGENTS.md` now asks for three things before a change is called done: do the main action twice,
leave and come back, and compare what the change says with what it wrote. A surprise that the task
did not name is reported or fixed, not passed over.

## What it saved

All 4 builders with the rule saved twice, and all 4 reported the surprise. Without it, 1 of 9 saved
twice and 6 of 9 reported it. One of the 4 also fixed the fault. The first step cost $0.39 with the
rule and $0.36 without it, at the same effort level. Measured on 2026-12-22 with Opus 5.6 on a busy
Apple M5 Pro. Real work was not measured.

## What we compared it with

The same instructions without the rule: nine runs, five at `high` effort and four at `medium`.

## What it can miss, and when to go back

The rule makes a fault visible; 3 of 4 builders still left it for somebody else. It covers one
person who repeats an action, not two programs that write at once. Remove it if reports stop naming
surprises.

## Where the idea came from

The faults that our reviews of real changes kept finding: a second press, a return to the screen and
a message that did not match the file.

## Commits or pull requests

Commit `8a6333a9dd`; [the experiment](../../experiments/2026-12-22-a-rule-to-use-what-you-built.md).
