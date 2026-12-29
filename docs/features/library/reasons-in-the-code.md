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
each with its part and the file it wrote most of. A part of the code stands once,
at its newest day; of one day the largest change comes first. A day shows a few
parts and a press shows the rest. A press on a change opens its part with that
change unfolded.

## A part

A part is a capability of the map. In a folder without a map it is a folder that
holds code. The list groups them by domain. In each group the parts that changed
last come first, with their day, and the others follow by name. A group of more
than six shows three and the opened one, and a press shows the rest below them. A
day stands only where one of the newest 300 commits gave a reason. The order holds while the Wiki is on
screen: a new commit gives its part a day and moves no row.

The page is a table under "Of N lines today": how many of those lines a change
still has, with a bar against the largest change shown, then its title and why:

- **Why it is this way**: at most five reasons, the one with the most code first.
- **What went wrong here**: at most three repairs, in the same order.
- How many lines are left, and a press for the changes that wrote them.
- **From tickets**: what up to three tickets for this part decided, found and
  left open. Absent where there are none.

The rows go by lines, so the change that gave the part its day in the list seldom
comes first: **Newest reason** above the rows names that day, and a press unfolds
the change.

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
