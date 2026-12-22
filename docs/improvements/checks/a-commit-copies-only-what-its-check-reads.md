---
title: "A documentation commit copies only what its check reads"
doc_type: improvement
status: current
area: process
date: 2026-12-22
result: "the commit check went from 8.7-12.7 s to 3.0-6.1 s"
---

# A documentation commit copies only what its check reads

## The problem

Before a commit that touches a document, a check builds the document bundle from the staged files, so
a broken document never enters history. It first copied the whole repository to a temporary folder:
13,002 files, of which it read a quarter. Every documentation commit waited for that copy, and the
wait grew with each file added anywhere.

## What we did

We recorded which files the generator opens. They are all under `docs`, `samples` and `scripts`, so
`.githooks/pre-commit` now copies those three folders from the staged files, 3,265 in all.

## What it saved

Three runs of each version in turn, on one Mac at load about 27 (2026-12-22): 9.1, 8.7 and 12.7 s
before, 3.2, 6.1 and 3.0 s after.

## What we compared it with

Reading the working copy without copying. It would judge text that is not in the commit, which is the
mistake the copy exists to prevent.

## What it can miss, and when to go back

If the generator starts to load code from a fourth folder, the load fails and the commit stops, so the
folder gets added. A missing folder it only looks for would go unnoticed here; CI builds the bundle
from the whole repository.

## Where the idea came from

Our own search for hooks and tests whose cost grows with the repository.

## Commits or pull requests

Branch `fix/e2e-fixed-waits`, commit "fix(hooks): copy only what the document check reads".
