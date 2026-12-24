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
through a link, so the two paths differed. The script first compared the real
path, and now asks Node (`scripts/i18n/build-messages.mjs`).

A test makes a repository with this hook, breaks a file, and expects the commit to be refused.

## What it saved

Not measured. We do not know of a broken file that got through, other than the one planted to show it.

## What we compared it with

The commits name no other way. A test of the script alone would not have found this: the script was
right, and only the way the hook calls it was not.

## What it can miss, and when to go back

This file first said that 26 other scripts compared the paths in the old way and that this was harmless.
Both were wrong. The same day [162 scripts](../reliability/a-script-knows-it-was-started.md) were found, and
another check had passed for months in folders with a space in their name. All of them ask Node now.

A check has to be seen refusing once, on each system it runs on. If a hook is added that runs a copy,
break something first.

## Where the idea came from

Found while [a feature's words](../architecture/a-small-feature-is-one-folder-and-one-line.md) moved into
its folder and the hook had to look there.

## Commits or pull requests

`44224ed89c` and `d85fdcee0c`, on a branch and not on `main` when this was written. The hook came with
`cc1cde511a`. Slice S35, part 4.
