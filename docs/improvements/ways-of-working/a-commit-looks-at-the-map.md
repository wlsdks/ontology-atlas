---
title: "A commit that changes code looks at what the map says of it"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "3 of 3 agents corrected the map with the code, before 0 of 3; 1 commit in 10 is stopped"
---

# A commit that changes code looks at what the map says of it

## The problem

89 entries of our own map (`docs/ontology`) each describe one source file. Agents changed those files and
left the text as it was. In the 30 days before 25 December 2026 a file changed 11 times together with its
entry, and 66 entries were behind their file.

## What we did

When a commit changes a file that an entry describes, Git stops it and names the entry. The commit goes in
once the entry is corrected in the same commit, or its message says `still true: <slug>`. A merge passes, and
an urgent commit may say `not read: <slug>`. The code is in `.githooks/commit-msg-map.mjs`.

An agent without the Atlas server may now correct the words of an entry in its file. Before, our own rule
forbade it, and that alone stopped two of six agents.

## What it saved

Agents that did not know of the trial made small changes on 25 December: with the rules as they were 0 of 3
corrected the map, with a sentence in the rules 4 of 6, with the stop 3 of 3. Replayed over the 5,654
commits since 13 December, it stops 578, with one entry to read in most of them.

## What we compared it with

Reading entries at night, after each merge, or the most changed first. None met more of the outdated texts
than the mark set before counting.

## What it can miss, and when to go back

"Still true" can be written without reading. Git shows it: after 20 looks in a row that corrected nothing, or
two that somebody corrected later with the file unchanged, the step asks for the sentence that was checked.
After 20 more that corrected nothing it turns itself off and says so. `pnpm map:looks` prints where it stands.

An entry whose truth depends on another file than the one it names is not asked about.

## Where the idea came from

Our own trial.

## Commits or pull requests

The trial and the replay are in the research on rules against small models of the same day, which comes
with pull request #5285.
