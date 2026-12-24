---
title: "What the rest of the app may ask Git stands in one place"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "10 of 26 names were taken from inside the Git module, now none; the list is no shorter (27)"
---

# What the rest of the app may ask Git stands in one place

## The problem

The part of the app that runs Git had seven inner modules open to everyone. Others took what they needed
from inside, so a change there could break a stranger, and nobody could read what the app asks Git.
Some put the answer together themselves, and one of them left out the check whether Atlas trusts the
repository.

## What we did

`src-tauri/src/git.rs` lists what others may ask, in five groups. Everything below is private, so the
compiler refuses the rest. Where callers had joined parts by hand, Git now gives the whole answer.

## What it saved

Others used 26 names, 10 of them from inside. The list has 27. It is not shorter, and was not meant to be:
none of them is a part any more.

## What we compared it with

Moving Git to a crate of its own. It cannot leave yet: it still asks three other modules for
permissions, for a chat, and for which files stay hidden.

## What it can miss, and when to go back

A clean-up that was to change nothing found an old fault. "Find what the ontology misses" asked for the
dates of code files with the permission of the map folder. Someone who had picked only the map folder
inside a repository was refused, the refusal was read as an empty list, and code newer than its concept
was never found. Two folders of the same type had been easy to swap. The top of a repository is now a type
that only the trust check makes.

One name has to stay open, because the framework finds commands by their path. A test refuses it
everywhere but in the root. The two other large modules, [`llm`](a-text-leaves-only-with-its-line-in-the-log.md)
and [`vault`](a-read-of-a-folder-starts-from-its-permission.md) have their doors since.

## Where the idea came from

The review of [the knot](../ways-of-working/a-plan-is-read-against-the-code.md). A module with one front
door is a common practice.

## Commits or pull requests

`98464979f0`, `a26a9b5a56`, `3dfd195b37`, `62f2b922b9`, `a6f4c58cd6`, on a branch for the next pull request when this was written. Slice S33, part 1.
