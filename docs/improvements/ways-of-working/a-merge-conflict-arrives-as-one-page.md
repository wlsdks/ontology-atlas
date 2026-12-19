---
title: "A merge conflict arrives as one short page"
doc_type: improvement
status: current
area: process
date: 2026-12-12
result: "39 lines to read in the middle case, not 829"
---

# A merge conflict arrives as one short page

## The problem

An agent or person who merged main read whole files with conflict marks: 829 lines in the middle
case, with nothing that said why the other side had changed them.

## What we did

`pnpm conflicts:resolve` settles what needs no thought. Generated files are generated again. A
separate program that knows the structure of code joins others, and its answer is taken only if
every line of both sides is still there. The rest comes as one page: what each side changed and the
commits behind it. A second check says which lines a finished merge has lost.

## What it saved

Replayed over the 81 merges with conflicts of 14 days (2026-12-12): 39 lines in the middle case and
14 merges settled completely. Without the extra program, 44 lines.

## What we compared it with

Keeping both sides when both added text, refused: it was wrong 3 times in 10.

## What it can miss, and when to go back

Two changes that fit line by line and contradict each other in meaning. The tests decide that. The
check for lost lines named 23 of 788 merges; in 4 of them a line was only worded differently.

## Where the idea came from

[mergiraf](https://codeberg.org/mergiraf/mergiraf), GPL-3.0, used as a separate program on the
computer and never as a part of ours.

## Commits or pull requests

Commits `3dae71210d` and `aa2f0e3e04`.
