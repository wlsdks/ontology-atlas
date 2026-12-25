---
title: "A commit that changes code looks at what the map says of it"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "6 of 6 agents corrected the map with the code, before 0 of 3; 1 commit in 10 is stopped"
---

# A commit that changes code looks at what the map says of it

## The problem

89 entries of our own map (`docs/ontology`) each describe one source file. Agents changed those files and
left the text as it was. In the 30 days before 25 December 2026 the words of an entry were corrected 9 times
in the commit that changed its file, and 68 entries were behind.

## What we did

When a commit changes a file that an entry describes, Git stops it and names the entry. The commit goes in
once the entry is corrected in the same commit, or its message says `still true: <slug>`. A merge passes, and
an urgent commit may say `not read: <slug>`. The code is in `.githooks/commit-msg-map.mjs`.

An agent without the Atlas server may now correct the words of an entry in its file. Before, our own rule
forbade it, and that alone stopped two of six agents.

## What it saved

Agents that did not know of the trial made small changes on 25 December: with the rules as they were 0 of 3
corrected the map, with a sentence in the rules 4 of 6, with the stop 6 of 6. All of the last three found a
sentence that had been wrong before they came. Replayed over the 5,654
commits since 13 December, it stops 578, with one entry to read in most of them.

## What we compared it with

Reading entries at night, after each merge, or the most changed first. None met more of the outdated texts
than the mark set before counting.

## What it can miss, and when to go back

"Still true" can be written without reading. Git shows it: after 20 such commits in a row that corrected nothing,
or two whose entry somebody corrected later by itself, the step asks for the sentence that was checked.
When 20 commits with that sentence corrected nothing either, it asks to be turned off with a file in the next
commit. `pnpm map:looks` prints where it stands. Delete the file to turn it on again.

An entry whose truth depends on another file than the one it names is not asked about. An amended commit keeps
its line, so code added by the amending is not asked about when the line is there. A right map looks the
same as a step that finds nothing, so the step may end within days because it worked; look at the entries
behind before you leave it off.

## Where the idea came from

Our own trial.

## Commits or pull requests

Pull request #5292. The first twelve trials and the replay are in the
[research](../../research/2026-12-25-rules-against-small-models.md) of the same day.
