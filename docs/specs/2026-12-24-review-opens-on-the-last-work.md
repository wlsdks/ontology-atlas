---
title: Review opens on the last work
doc_type: spec
status: current
area: git
date: 2026-12-24
decisions: [11505f44-d4b1-4ec4-9c19-c22cd1567629, c2e90f5d-6088-4d70-888e-233512a8dd1a]
---

# Review opens on the last work

**In one minute.** The To review tab gains one section at its top: the last work, the code files it
changed, which of them a concept on the map cites, and the changed lines in place. The list that
stands there today stays below it, unchanged. This is C1 of
`docs/specs/2026-12-24-after-the-feature-review.md`.

## Person and moment

A developer whose agent just said "done". They have about a minute and ask what this work changed
that the map describes, and what it changed that the map does not.

## Why

- Today's list is ordered by size and names seven groups, so a small new change lands low or in
  Other changes. It answers "what fell behind over months", not "what just happened".
- 71% of merges on this repository marked no concept, though 22 of 24 sampled changed behaviour.
  Review said nothing about them.
- A person judges a row by reading the changed lines, and a row shows a file name.

Three directions were drawn on this repository's real merges and shown to three simulated readers
each with the question above. Only this one was answered in full by all three; today's page and the
same cards sorted by date answered the second half for none.

## What it shows

1. **Which work.** The checkout the map's code is bound to, or the repository around the folder.
   When its branch is ahead of the integration branch, the work is every commit the branch adds.
   On the integration branch it is the newest first-parent commit or merge that changed a code file.
   Work that changed only documents, tests or data is passed over, and one line says how many were.
2. **One sentence.** How many code files changed, and how many of them a concept cites.
3. **Files a concept cites**, first, each with the concept's name, then **files none cites**. Each
   row gives the added and removed line counts and opens to its changed lines. Five uncited rows,
   then Show more.
4. **For a cited file**, the detail pane that exists: what the document says, Open document, Show on
   map and Still true, when the list below holds that concept; otherwise the first three.

It never says a file is missing from the map as a fault: a concept usually cites one entry file, so
most changed files are cited by none. The words are "cited on the map" and "not cited".

## Not in this slice

Uncommitted edits, earlier works as a list, choosing concepts by an agent (C2), any new write, and
any change to the order or content of the list below.

## Acceptance

1. On a branch two commits ahead of the integration branch, the section names both commits' files as
   one work; on the integration branch it names the newest merge that changed code, and a newer merge
   of documents alone is passed over and counted.
2. A file cited by a component is listed as cited, not only one cited by a capability.
3. The changed lines of one file open and close in place, and the file list does not move above it.
4. After leaving Review and coming back, the same file is open and the scroll is where it was.
5. Outside Git, with no code folder, or when the read fails, the section is absent or says why in one
   line, and the list below is as it is today.
6. A repository's hooks, filters and textconv programs do not run for this read.

## Undoing it

One section, one command and one bridge. Removing them returns the page to today's.

## Revisions

- 2026-12-24: written.
- 2026-12-24: built. The question for which concepts cite a file is new (`concepts-citing`), since
  `concepts-of` names none when two concepts cite one file. Several files may stand open at once, since
  closing one above a press would move the list. Generated files are passed over with documents, tests
  and data. With several connected code folders the newest work is shown.
- 2026-12-24: after review. With no tab chosen, Review opens on To review when a last work exists, even
  with nothing to recheck (narrows decision 11505f44). The pane beside a work no longer repeats the
  changed code, and its note says the press covers every change since the last check. A preview starts
  past the imports. A cut history, a withheld file and a new empty file each say so.
- 2026-12-24: one rule for every screen. Last work and Merged named different concepts on 49 of 273
  merges of this repository, since Merged asked only for capabilities. `concepts-of` now gives every
  concept a file touches with its reason (its document, by path, in its text, or near and in which
  folder), that none does, or why it was not looked at. `concepts-citing` and `cited-by` are gone. Only a
  path marks a concept in a list or a count. Text marks were built and held back: over the last 20
  merges they took the concepts Merged names from 23 to 42.
- 2026-12-24: near marks built, measured and held back. Thirty merges of this repository were given an
  answer key before any rule ran. Path marks alone: 9 right, 3 wrong, 26 missed. With near marks: 14
  right, 9 wrong, 21 missed. The near marks by themselves: 5 right, 6 wrong. Two of the wrong ones
  are release chores that only moved the version in `src/views/download`. The sample is small, but a list
  called changed concepts cannot be wrong more often than right. The rule still answers near, and the
  pane of the one file tells it with its folder. Marks in lists may return when a larger key shows
  near marks right at least as often as path marks, which were right 9 times of 12.
- 2026-12-24: what the one rule changes with path marks alone. Over the 273 merges both tabs answer
  alike, and 160 still mark nothing, as before. Last work names what it named; Merged names the
  shared element whose file changed and no longer the capabilities that list it, on 43 merges. A file
  commits moved is followed by every name it had, on both tabs, the map and in Work status, which
  therefore wait for the read of Git the screens share.
