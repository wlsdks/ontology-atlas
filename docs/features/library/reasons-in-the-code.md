---
title: "Wiki: why the code is as it is"
doc_type: feature
status: current
area: library
routes: [/library]
---

# Wiki: why the code is as it is

The Wiki of a codebase folder opens on what its commits said about the code that
still stands. Nobody writes these pages: an agent or a person says why in a
commit, and the words stand here for as long as the lines that commit wrote do.
When the last of those lines is replaced, the reason leaves with them. The plan,
its measurements and what it must hold to are in
[the spec](../../specs/2026-12-29-wiki-written-by-work.md).

## The list of parts

A part is a capability of the map. In a folder without a map it is a folder that
holds code. The list folds like folders: parts under their domains, by name, with
how many a domain holds; without a map, folders under the folders above them. It
stands folded but for what holds the open part, and whole while there are twelve
parts or fewer. What a person folds or unfolds stays so while Atlas is open.
**Recent** stands above the parts, and **Pages and sources** below them.

## The first screen

**What changed lately, and why**: the parts that changed, by day, and beside them
the newest change of each that gave a reason, whole. A part of the code stands
once, at its newest day; of one day the largest change comes first. **See this
part** opens the part on that change.

## A part

Two areas stand side by side. The first says what the part is and lists titles:

- **Why it is this way**: at most five reasons, the one with the most code first.
- **What went wrong here**: at most three repairs, in the same order.
- **From tickets**: what up to three tickets for this part decided, found and
  left open. Absent where there are none.
- **Other changes**, folded: the changes that wrote the other lines, 20 at a press.

The second holds everything the titles name, in the same order: the day, the
whole message, how many of its lines still stand, the files they stand in, and the
change in Git. A press on a title brings its reason to the top; scrolling moves
the mark among the titles. The words are the commit's own; Atlas neither rewrites
nor translates them.

The arrow keys walk the titles, Enter goes into the reason, Escape comes back. In
a narrow window the list of parts folds behind a press in the title bar, and in a
narrower one the titles and the reasons take turns.

## Finding

The box looks through the names of parts, pages and sources, and through every
commit's title and reason. A reason is found only while its code stands, also where
its files have another name or folder by now. At most 20 of the newest are told,
and after them those that only a moved file leads to. Looking for what moved takes
longer, seconds the first time in a long history, so the others are shown at once
and the list says that it still looks until those are added at its end.

## What it does not claim

- A commit with a title alone gives no reason. A part that has only those says
  so and shows the titles.
- No commit yet, no Git, a folder Atlas may not read, or Git that fails: one
  sentence each, with the way out where there is one.
- A file over 1 MB, the files past the first 200 of a part, and one Git cannot
  read are left out; the page says how many.
- A shallow clone (`git clone --depth`) names its oldest commit for every older
  line. Atlas gives that commit as the reason of none, and says how to fetch the
  rest.
- A line of brackets alone keeps no reason.
- A moved file is followed as Git pairs the two names, by what stands in them. One
  rewritten as it moved, and one a merge itself moved, is not followed. Where Git
  cannot tell all the moves of the history within five seconds, search finds
  reasons by the names of then alone until Atlas starts anew or a new commit moves
  the file.

Nothing is stored. The answer is worked out from Git and kept in memory while no
commit is made, so a new commit shows by itself within seconds. Nothing leaves
the computer.

## Pages and sources

The written pages and the sources they cite keep their screen
([Library](workspace.md)), reached from the row at the foot of the list; **Back to parts** in
its title bar returns. The Wiki gives back what this folder had open last, each part and the first
screen at its own place, and the words in the search. Another folder opens without the
part the address names. Where Git
has nothing to tell and the folder has pages or sources, as in an organization's
folder, it opens on those.

`?tab=parts` is the first screen; `?part=<slug or folder>&change=<commit>` a part
on that change.
