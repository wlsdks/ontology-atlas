---
title: One pile into sensible commits
doc_type: idea
status: draft
area: git
date: 2026-12-22
description: "A pile of changed files is proposed as a few commits; the person moves files between them and presses."
---

# One pile into sensible commits

**Rank: last of four. Rough size: large as asked, small as cut down below.**

## Person and moment

After an afternoon with an agent, 38 files are changed: a repair, a new screen, and some tidying. The
person wants the repair on its own, so that it can be understood or undone later.

Nobody was observed. Here the pile is rare: of 37 working folders of this repository, 33 had no uncommitted file on
2026-12-22, and the other four had 11, 16, 22 and 38. One agent in one folder of its own mostly keeps
the piles apart already.

## Problem

**Today** people commit everything as "updates", tick by hand, or tell the agent: *commit this in
sensible pieces*. The last one is easy and hard to beat. The agent that wrote the change knows why.

Experts split a pile with `git add -p`, part by part, also inside one file.

## Idea

Beside the changed files, a press: *Suggest commits*. The files stand in a few groups, each with a title
to edit. The person moves files, then commits the groups one after another. Nothing is committed before
they have seen every group, and every file is in exactly one.

**What the group is, in this order**

1. **The conversation that wrote it**, for files a conversation in Atlas wrote. This waits for landing 5
   and its decision. For an agent in a terminal it is not known.
2. **The concept it belongs to**, where the map cites the file. The map is thin: in 30 days here, 4% of
   the changed code files were cited, and 18% lay in a folder with a cited file.
3. **For the other four fifths, the folder**, with a test beside what it tests. That is a guess about
   place, not about purpose, and the group says "same folder", never a reason.

So the map, which should make this ours, decides almost nothing today. That is the main reason for the
last place.

**The smallest version worth using** is not a proposal at all: a press on a folder's heading in the list,
*Only these*, that ticks just that group. The person commits, and the rest stays. It needs no model,
sends nothing and could be tried in days. A file that holds two purposes needs landing 4, parts of a
file.

## What is new

[GitHub Desktop](https://github.com/desktop/desktop/tree/562197e) already does the large version: an
assistant splits the chosen changes into several commits, and the program checks that each change lands
in exactly one and that the sum is what was chosen. In its code we found a question about sending the
changes away, and none that shows the plan before committing (source read 2026-12-22, not used). People
also ask for named groups of uncommitted changes:
[98 reactions](https://github.com/microsoft/vscode/issues/249974) on one request. So ours would catch
up. Its own part would be the plan shown first, no text sent anywhere, and groups by who wrote them.

## What would prove it wrong

- **The groups are wrong.** Take 20 merged changes with three commits or more, hide how they were split,
  and group the files by the rule above. If fewer than half of the files land with the files they were
  really committed with, or if folders alone do as well as concepts, there is no idea here. A script
  can do this in a day. **Do this first.**
- **The agent does it better.** Ask an agent to split the same 20. If people prefer its split in 14 of
  20, offer that sentence and build nothing.
- **There is no pile.** Count uncommitted files at each commit for two weeks in five repositories. If
  mixed piles are under one in ten, ticking by hand is enough.
