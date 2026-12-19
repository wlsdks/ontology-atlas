---
title: "An answer to an agent has a limit and says what it left out"
doc_type: improvement
status: current
area: mcp
date: 2026-09-28
result: "12,000 concepts: one health answer went from 29.9 MB to 107 KB"
---

# An answer to an agent has a limit and says what it left out

## The problem

On a map of 12,000 concepts several answers were about 30 MB, because each carried a whole report
inside. No agent can read that. Whatever an agent does read stays in its conversation and is paid
again on each later step.

## What we did

An answer gives counts, the most important items and how to ask for the rest. When something is cut,
the answer says so and gives the total. Later we replayed two recorded agent sessions and found
more: a long status line repeated after every write, and spaces that only served the eye.

## What it saved

Health 29.9 MB, then 107 KB; the compiled graph 44.0 MB, then 10 KB; a search for evidence 12.8 MB,
then 57 KB. Memory after these questions 186.7, then 82.0 MB (pull request 2091, September 2026).
The later cuts made the answers of two recorded sessions 16 % and 20 % shorter.

## What we compared it with

Letting the agent set the limit. It can, but the answers without a limit were the ones that failed.

## What it can miss, and when to go back

An agent may take the first page for everything. This is why the total and the cut are always
stated.

## Where the idea came from

Our own recordings of what agents received.

## Commits or pull requests

Commit `189faae7dd`; pull request 2091.
