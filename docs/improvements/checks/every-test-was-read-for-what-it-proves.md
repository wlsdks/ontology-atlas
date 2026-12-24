---
title: "Every test was read once, to see whether it can fail"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "549 of 25,653 test cases judged unable to catch what they name; deleting tests saves almost no time"
---

# Every test was read once, to see whether it can fail

## The problem

With many sessions at once, tests grow faster than anybody reads them, and a green run does not show
that a test can fail. One cause is shown, by planting the defect: another rule had already refused the
input, so a test of a refusal passed without its own rule. Why so many were written that way is unknown.

## What we did

Agents divided the folders, read every test case and asked which promise it keeps and which defect
would make it fail. A finding was only a claim, so the rule for a repair or removal was to plant the
defect first: a repaired test had to turn red, and a removed one needed another test that did. Two
removed cases are known to have skipped this.

## What it saved

The verdicts of the readers, added up on 2026-12-24 (a test inside a loop counts once):

| Verdict | Cases |
|---|---|
| Keep | 23,450 |
| Delete | 665 |
| Cannot fail, or proves something else | 549 |
| Join with another | 523 |
| Keep, but make faster | 466 |

Deleting saves little. Expected: 31 of 1,252 summed seconds of unit tests, about 2.5 %, if all cases of
a file take equally long. Measured in one group: 997 cases became 844, and 28.9 s became 28.5 s.

The gain is in tests that could not fail: each repair is tried with the defect it names. Repairing them showed real defects: the wiki log named the
wrong sources, Needs you said that nothing waits before it had read everything, and a map turn never
stopped where it should, in 8 of 8 real layouts.

## What we compared it with

Deleting by age or length, refused: neither says what a test protects.

## What it can miss, and when to go back

The verdicts are agents' judgements. Only part of the repairs is in
`main`. `pnpm tests:fail-first` tries only the tests of fixes, so new tests of a feature can bring the
problem back. Some browser helpers were read only in part.

## Where the idea came from

Planting defects to judge a test is known as mutation testing. No outside text was used.

## Commits or pull requests

#4989, #5002, #5004, #5005, #5008, #5011 and #5024. The counts are the sums of the readers' result
files, which are not in the repository; the estimate uses `scripts/data/vitest-file-durations.json`.
