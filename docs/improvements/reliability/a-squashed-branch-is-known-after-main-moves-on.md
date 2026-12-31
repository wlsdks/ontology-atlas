---
title: "A squashed branch is known after main changes the same files again"
doc_type: improvement
status: current
area: desktop
date: 2026-12-31
result: "30 of 30 squashed branches are known as merged; 21 of 30 were before. A squashed branch costs about 16 ms more to ask about, any other about 5 ms less"
---

# A squashed branch is known after main changes the same files again

## The problem

A squash merge puts a branch's work into main as one new commit, so main's history does not have the
branch's own commits. Atlas asked in two ways whether such a branch was merged. A ticket looked for a
commit of main that has all of the branch's changes. Work compared the branch's files with main as it
stands now. Once main changed one of those files again, the ticket said merged and Work said that
commits were left. The cleanup used neither and said "Not in main yet".

## What we did

One rule now answers all three: `src-tauri/crates/main-line/src/in_main.rs`. It takes the newest 64
commits of main that touched the branch's files, and tries to merge the branch into each. Where that
changes nothing, and that commit came after the branch and main parted, main has the work. One Git process tries them all, and what it writes goes into a
temporary folder. The answer has a fourth value, "not known", for a Git that is too old or two
histories that do not meet. The cleanup still keeps every branch whose commits main does not have: the
answer only chooses the words.

## What it saved

We took 30 branches of this repository that had gone on beside main, and made a squash of each on the
main of that day. The old rule knew 21 of the 30, the new one all of them. The time is for all 30 in a
row, the median of ten rounds, with the two rules taking turns to go first.

| 30 branches | Before | After |
|---|---|---|
| Not merged | 332 ms | 189 ms |
| Squashed | 311 ms | 777 ms |

## What we compared it with

The first version asked Git for the changed files, the two commits and the place of its objects again,
which Work had already read. It took 513 ms and 843 ms. Handing those over took away two to three runs
of Git for each branch, and brought it to 197 ms and 568 ms.

That version was wrong in one case, which a review found. A branch that took back a change main had already
merged was told as in main, because a commit from before that merge lacked the change too. Work had
answered that case rightly before. Asking where the two parted, and whether the commit found came later,
costs two more runs of Git for a squashed branch: 777 ms.

## What is left

A squashed branch takes longer to ask about, since its merges have to be tried. Work keeps the answer until
a branch moves. The time of the whole cleanup was not measured, and neither was Windows.

Work that main took in and later took back still counts as merged, as it does after an ordinary merge. A
merge program that only says yes, named in `.gitattributes`, is left out of the trial from Git 2.41 on. One
named in `.git/info/attributes` or by an older Git is not, and can make other work look merged.
