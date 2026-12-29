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

## The first screen

**What changed lately, and why**: the newest changes that gave a reason, by day,
each with a small picture of the code it wrote. A part of the code stands once,
at its newest day; of one day the largest change comes first. A day shows a few
parts and a press shows the rest. A press on a change opens its part with that
change unfolded.

## A part

A part is a capability of the map. In a folder without a map it is a folder that
holds code. The list names every part under its domain; from 61 parts on each
group shows the four that changed last, and a press names them all.

The page shows today's code of the part as one column. Each piece of it runs into
the row that says why it was written, and is as tall as the lines that change
still has:

- **Why it is this way**: at most five reasons, the one with the most code first.
- **What went wrong here**: at most three repairs, in the same order.
- The rest of the code in grey, and a press for the changes that wrote it.
- **From tickets**: what up to three tickets for this part decided, found and
  left open. Absent where there are none.

A row unfolds to the whole message, the files its lines stand in, and the change
in Git. The words are the commit's own; Atlas neither rewrites nor translates
them.

## Finding

The box looks through the names of parts, pages and sources, and through every
commit's title and reason. A reason is found only while its code stands. At most
20 of the newest are told.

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
- Search finds a commit by the names its files had then: a reason from before a
  file moved stands on the page of its part, and search does not find it.

Nothing is stored. The answer is worked out from Git and kept in memory while no
commit is made, so a new commit shows by itself within seconds. Nothing leaves
the computer.

## Pages and sources

The written pages and the sources they cite keep their screen
([Library](workspace.md)), reached from the two rows at the foot of the list; **Back to parts** in
its title bar returns. The Wiki gives back what this folder had open last. Where Git
has nothing to tell and the folder has pages or sources, as in an organization's
folder, it opens on those.

`?tab=parts` is the first screen; `?part=<slug or folder>&change=<commit>` a part
with a change unfolded.
