---
title: Find lost work
doc_type: idea
status: draft
area: git
date: 2026-12-22
description: "Atlas shows the commits, branches and stashes that nothing holds any more, sorts out the litter, and brings one back on a new branch."
---

# Find lost work

**Rank: first of four. Rough size: medium for the smallest version, one read and one press.**

## Person and moment

A developer who gives work to several agents looks for something they know they had: a plan, half a
screen, a branch from two weeks ago. An agent has rebased, reset, dropped a stash or deleted a branch
since then. They search the branch list and it is not there.

Nobody was observed in this moment. The repository below is ours, and what stands in it was found by
looking, not because somebody missed it.

## Problem

Git usually still has the work. A commit that no branch holds stays for weeks: by default at least two
after Git last had a reason to keep it, and a branch's own record of its past places lasts 30 to 90
days ([Git's clean-up rules](https://git-scm.com/docs/git-gc), read 2026-12-22). Most people do not
know that, and nothing tells them the time is running.

**Today** an expert types `git reflog` or `git fsck` and reads a list of codes. Everybody else asks
an agent, or writes it again. An agent can do this search too, but it returns the same litter.

**The litter is the real problem.** We sorted this repository's 551 commits that nothing holds, with a
script and without changing anything, on 2026-12-22:

| What they are | Commits |
|---|---|
| Merge commits, probably most of them trial merges; not opened, so hand edits inside them are unknown | 197 |
| Same title and author as a commit that a branch holds: amended or reworked | 118 |
| Exactly the same change as a commit that a branch holds: moved by a rebase | 90 |
| Pieces of 41 dropped stashes | 83 |
| Empty | 1 |
| **Left over**, on 25 separate lines of work | **62** |

Of the 25, six have 20 lines or more that `main` does not contain. The largest are a plan of 158 lines, a
parked screen of 230, a feature of 349 and a test of 68. Of the 41 stashes, 10 are wholly in `main` and 16
have 20 lines or more that are not. So **551 rows become 22**. The line of 20 is ours, and a lost change can
be one line long, so the smaller ones stay in the closed line below. Whether any of the 22 is a real loss,
only the person who wrote it can say. At least one was put aside on purpose.

## Idea

In Git, a press: *Look for lost work*. Atlas answers with a short list, newest first. A row says what
it held in words, not codes: its title, the files, how many of its lines are in no branch, when it was
written, and what it was, such as *a dropped stash*. A press opens its changes, read as any commit is.
*Bring it back on a new branch* makes one branch and touches no file. What was sorted out stands in one
closed line with its count and the reason, so nothing is hidden silently.

**The smallest version worth using:** that list and that press. Text that was staged but never
committed, which Git keeps without a file name, and hand edits inside a merge come later.

**What it cannot do**, said on the screen: text that was never committed, stashed or staged is not in
Git, and work that Git has cleaned away is gone. A file that may hold secrets is named without text.

**It costs time**: the search took one to two minutes here, 26 seconds of it computing. So it runs only
on a press, says so and can be stopped. It never runs by itself.

**What our plan already covers.** Discard keeps the text until Atlas closes. Landing 2 keeps a copy
before a folder goes, and landing 4 keeps a deleted branch, both for 30 days. All three work only for
acts done **in Atlas**. This is for everything else: agents, terminals, other programs, and the time
before Atlas. Both should end in one list, so that a person looks in one place.

**Why ours is better here.** Agents move and drop commits far more often than people, and in folders
the person never opens. Atlas can also name the map's concept when a lost change touched one; that is
rare (4% of changed code files here), so it is an extra, never the way to find something.

## What is new

Parts of the source of nine open programs were searched on 2026-12-22.
[lazygit](https://github.com/jesseduffield/lazygit/tree/0e4fe54) shows Git's record of past places and
can step back through it, but says that this does not cover stashes or uncommitted text.
[Jujutsu](https://github.com/jj-vcs/jj/tree/fb95850) records every act of its own, so little is lost
if one uses it from the start. In the parts we hold, we found no graphical program that searches for
commits nothing holds, and none that separates leftovers from loss. New is the sorting.

## What would prove it wrong

- **The sorting is poor.** The owner reads the 22 rows. If none is something they would want to have
  known about, the list is still litter. It costs ten minutes and needs no build. **Begun on 2026-12-22;
  see below.** Next: the other sixteen.
- **It hides a real loss.** Plant 20 lost changes among rebases, amended commits and stashes in a copy.
  One that lands in the closed line without its reason ends the rule that put it there.
- **Nobody loses anything.** Ask five people who work with agents when they last lost work in Git. If
  fewer than two can name a case, it is a rescue nobody needs.
- **The agent does as well.** Give an agent one paragraph asking for the same sorting. If its list is
  as short and as right, a shared paragraph is enough.

## The first test, 2026-12-22

The owner was shown six of the 22 rows and recognised **one** as something they had lost sight of: the plan of
158 lines for a local model. It was brought back on a local branch and led to
[a new idea](a-local-model-without-a-terminal.md) the same day. None of the other five was something they
missed. **Sixteen rows were not shown, and this is one person in one repository.** The list was not litter, but
five of six rows told them nothing. If the rest go the same way, the list is worth a look now and then, not a
place on the screen that asks for attention.
