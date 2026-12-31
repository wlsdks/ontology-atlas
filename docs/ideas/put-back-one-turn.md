---
title: Put back everything one turn changed
doc_type: idea
status: superseded
superseded_by: docs/specs/2026-12-31-undo-by-agent-task-and-ticket.md
area: git
date: 2026-12-29
description: "One press on the Git screen returns the worktree to what it was before an agent's turn, files changed through a shell command included."
---

# Put back everything one turn changed

## Person and moment

Someone asked an agent for one thing and got another, or got it with ten files they did not
expect. They want the folder as it was before they asked. Nobody was observed; the wish is among the
most voted ones for two agents ([research, need 1](../research/2026-12-29-what-people-still-want-from-git.md)).

## Problem

Agents put back what their own editing tool wrote, and miss what a shell command changed. A user
showed one that reported success while such files stayed changed. Atlas has the same gap for chats in
its own window: for a change that came with a shell command it says that it cannot tell whose it is.

## Idea

As a turn starts, Atlas saves the worktree's whole state, uncommitted and new files included. After
the turn the Git screen offers *Put back this turn*. A file that changed again since is left alone and
named. Commits the turn made stay reachable.

## What is new

Going back is not new. Covering what a shell command changed, and saying which files it left alone,
is what we did not find.

## What would prove it wrong

- In a throwaway repository, ten turns, half of them editing through the shell: fewer than all files
  come back exactly, or a file nobody asked about changes.
- The copy takes over a second in this repository, or holds files a scan for secrets would refuse.
- Atlas cannot tell when a turn begins for an agent in a terminal, where most turns happen here.
