---
title: "No Git command that changes a repository starts while another holds it"
doc_type: improvement
status: current
area: architecture
date: 2026-12-25
result: "a planted Git write without its turn failed no test; now it is refused before it starts"
---

# No Git command that changes a repository starts while another holds it

## The problem

Atlas commits, makes branches and removes folders for several pieces of work at once. Each is to wait for its
turn on the repository. The turn was asked for in many places, but the part that runs Git never asked. Starting
a piece of work changed branches and folders with no turn, and a write planted without one failed no test.

## What we did

Whoever starts a Git command now says whether it is a question or a change. A change needs the turn as a
value, and only waiting for it gives one (`src-tauri/crates/hardened-git/`). A command called a question that is
not on the one list of questions is refused when it runs.

A start of work holds the repository only while it makes the branch, which is milliseconds. After that it holds its own
folder, so others can commit while packages install for minutes.

## What it saved

Not measured in time. The first check of all commands found one write that called itself a read: saving the
person's Git name and email.

## What we compared it with

A rule that searches the source for changing commands. It has to know every way to write one; the compiler
does not.

## What it can miss, and when to go back

The turn says that somebody waited, not for which repository. A person or an agent who runs Git in a
terminal takes no turn, so every change still looks again before it acts.

## Where the idea came from

Our own review of the finished structure, which planted the write.

## Commits or pull requests

Pull request #5207 (`d67df62bd4`, `c3873edb1d`).
