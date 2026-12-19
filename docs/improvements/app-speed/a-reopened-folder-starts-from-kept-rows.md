---
title: "A folder opened again starts from what was worked out last time"
doc_type: improvement
status: current
area: desktop
date: 2026-11-19
result: "50,000 files: from 6.5 to 7 s to 1.3 s"
---

# A folder opened again starts from what was worked out last time

## The problem

Every start read and worked out every file again, also when nothing had changed since yesterday.

## What we did

The app keeps what it worked out for each file in a small database beside its other caches, in the
crate `src-tauri/crates/vault-index`. On the next open it looks at each file's size, times and
identity. If they match, it takes the kept row; if not, it reads the file. A file that was changed
within the last two seconds before it was read is never trusted, because a second change could carry
the same time. Deleting the database costs only one slower open.

## What it saved

At 50,000 files with one change, 6.5 to 7 s before and 1.3 s after; at 10,000 files 0.25 s
(2026-11-19, in Node, without the step between the two programs).

## What we compared it with

Storing the rows as they are: they take 1.13 to 1.38 times the space of the notes themselves, so
they are compressed.

## What it can miss, and when to go back

A change that leaves size and times the same. Some disks do not keep the needed time; there the app
reads every file (see the file about change times). A new version of the parser must not take old
rows, so the store carries a hash of the code that made them.

## Where the idea came from

The two-second rule is the one Git uses for its own index ([racy
Git](https://git-scm.com/docs/racy-git)).

## Commits or pull requests

Commits `f905e81ffc` and `6ca5c1e1fc`.
