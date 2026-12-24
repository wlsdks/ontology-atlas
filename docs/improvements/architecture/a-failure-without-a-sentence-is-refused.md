---
title: "A new failure without a sentence fails a check"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; ten failures that had no sentence of their own got one"
---

# A new failure without a sentence fails a check

## The problem

When something fails, the person should read what happened in their own language. For old commands a test
asked for that sentence. For operations it did not look: a new failure passed every check with no words in
any language. A word that was misspelt on the page compiled too, and its case never matched.
[The trial](../ways-of-working/the-plan-was-tried-and-lost.md) showed both.

## What we did

Each operation's failures are now a closed list, read from the words its author writes anyway, so the list
cannot differ from what is said. The list is part of the page's generated types, so a misspelt word does
not compile. The test for sentences reads the same list, in four languages, and also names a sentence
whose failure is gone.

## What it saved

Not measured in time. On the first run ten failures had no sentence. They have one now.

## What we compared it with

Waiting for a later slice, S10, as the plan said. The trial showed that every operation written until then
could add another silent failure.

## What it can miss, and when to go back

A sentence can be there and still be of no help; a reader has to judge that. A failure this page does not
know, from another version, still shows the general sentence of its screen.

What an agent should do after a failure, and the details in a sentence, are still planned for S10.

## Where the idea came from

The trial of 2026-12-24.

## Commits or pull requests

`edef79fe51` and `b52ca66ca3`, on a branch for the next pull request when this was written. Slice S34, part 1.
