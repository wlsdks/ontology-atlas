---
title: "More text in a builder's brief did not lower its faults"
doc_type: improvement
status: historical
area: harness
date: 2026-12-22
result: "Four additions tried on 20 builds; none lowered serious faults, two cost more"
---

# More text in a builder's brief did not lower its faults

## The problem

Builders leave faults that a review finds later. The obvious answer is to tell them more.

## What we did

We built the same four real repairs with one addition at a time: a line that asks for fewer, larger
steps; the likely files pasted into the task; a list to check one's own work against; and questions
made from our past mistakes. We kept none of them.

## What it saved

Nothing. The figures are dollars for one build and high faults for each build, on Sonnet.

| Added | Builds | Cost, was | High faults, were |
|---|---|---|---|
| Fewer steps | 4 | $0.71, $0.73 | 1.00, 0.75 |
| Fewer steps and the files | 4 | $0.78, $0.73 | 0.25, 0.75 |
| A list to check against | 4 | $1.29, $0.98 | 0.50, 0.13 |
| Past mistakes | 4 | $1.17, $0.98 | 0.50, 0.13 |

Four more builds with fewer steps on Opus cost $1.78, was $1.84, with the same 0.50 high faults.

## What we compared it with

The same model at the same effort without the addition: `medium` for the first two rows, `high` for
the last two.

## What it can miss, and when to go back

Four builds are few: one fault moves an average by 0.25. The files lowered high faults by two in
four builds and raised low ones, which is worth another try with more builds. The faults were
counted by a reviewer, and no text was tried on Rust or on a large change.

## Where the idea came from

Common advice on prompts, and our own list of past mistakes.

## Commits or pull requests

[The experiment](../../experiments/2026-12-22-replay-of-four-real-fixes.md). Commit `e79e15cd81`
says where past mistakes are looked up instead.
