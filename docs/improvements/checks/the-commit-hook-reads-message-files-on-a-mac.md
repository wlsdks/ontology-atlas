---
title: "The commit hook checks the message files on a Mac too"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "from 2026-09-26 to 2026-12-24 the check passed every message file on a Mac; now it refuses a broken one"
---

# The commit hook checks the message files on a Mac too

## The problem

Before a commit, a hook checks the files that hold the app's words. On a Mac it had checked nothing since
it was written, on 2026-09-26, and it passed every time. A file cut short could be committed. Nobody
noticed, because a check that never refuses looks like a check with nothing to refuse.

## What we did

The hook runs a copy of the checking script in the temporary folder. The script starts its work only if
it is the program that was called, and it compared two paths for that. A Mac reaches its temporary folder
through a link, so the two paths differed. The script now compares the real path
(`scripts/i18n/build-messages.mjs`).

A test makes a repository with this hook, breaks a file, and expects the commit to be refused.

## What it saved

Not measured. The commits do not say whether a broken file ever got through.

## What we compared it with

The commits name no other way. A test of the script alone would not have found this: the script was
right, and only the way the hook calls it was not.

## What it can miss, and when to go back

26 other scripts compare the paths in the old way. That is harmless while they run from the repository.
The hook for the documentation also runs a copy, but from inside its folder, and there the two paths are
the same; we tried that with a script of one line on 2026-12-24.

A check has to be seen refusing once, on each system it runs on. If a hook is added that runs a copy,
break something first.

## Where the idea came from

Found while [a feature's words](../architecture/a-small-feature-is-one-folder-and-one-line.md) moved into
its folder and the hook had to look there.

## Commits or pull requests

`44224ed89c` and `d85fdcee0c`, on a branch and not on `main` when this was written. The hook came with
`cc1cde511a`. Slice S35, part 4.
