---
title: "A key typed into search matches the names once"
doc_type: improvement
status: current
area: desktop
date: 2026-11-29
result: "12,021 concepts: from 29.6 ms to 7.4 ms for each key"
---

# A key typed into search matches the names once

## The problem

Each key compared the query with all names twice: once to find matches and once more to count those
that were both a project and a concept. Every description was cleaned up again for every key, and
Korean names were read twice.

## What we did

One pass now returns the matches and the counts. The cleaned-up description is kept beside the name.
A sorting step was removed: the value it sorted by was the same for every concept, so it had never
changed an order. The query is handed on with a lower priority, so the letter appears at once.

## What it saved

29.6 ms before and 7.4 ms after, for a generated folder of 12,021 notes with descriptions of 300
characters, the middle of seven keys (2026-11-29). The matching later moved to Rust, where pull
request 4649 gives 10.2 ms before and 1.16 ms after for the names in the search window.

## What we compared it with

No comparison was recorded. Waiting for a pause in typing would hide the work and make the answer
later.

## What it can miss, and when to go back

The kept descriptions need memory and must go when the note changes.

## Where the idea came from

Our own profile.

## Commits or pull requests

Commit `d00fcb7f14`; pull request 4649.
