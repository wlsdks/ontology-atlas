---
title: "The first answer asks Git in two steps, not in 75"
doc_type: improvement
status: current
area: mcp
date: 2026-08-28
result: "from 1,102.8 ms to 130.0 ms"
---

# The first answer asks Git in two steps, not in 75

## The problem

An agent's first question should be answered sooner than it could search the code itself. The answer
says how old each summary is, and for that the server started 75 Git programs, to read nine
summaries and 66 old versions.

## What we did

One Git call now lists the history of all summaries together, and one more reads all old versions.
What was read for a commit cannot change, so it is kept until there is a new commit. If one busy
file uses up the limit of the common list, quiet files are asked one by one as before.

## What it saved

The middle of seven runs on our own map of 88 concepts: 1,102.8 ms, then 130.0 ms; asked again,
1,067.7, then 38.7 ms (pull request 1289, August 2026).

## What we compared it with

A first draft was faster still, because it left out the age of the summaries. Review found the field
missing, and the draft was refused. The final answer is equal to the old one in every field.

## What it can miss, and when to go back

Counting Git starts in a test keeps this from coming back; a time alone would not say why it grew.

## Where the idea came from

Git's own `cat-file --batch`, made for this.

## Commits or pull requests

Pull request 1289.
