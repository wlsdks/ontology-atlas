---
title: "A text starts only the desktop tests that read one"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "8 test files instead of 67 for a changed text; the step took 33 to 82 s on four of five pull requests"
---

# A text starts only the desktop tests that read one

## The problem

`pnpm test:desktop:check` runs 67 test files about the packaged app: release files, signing, the
download page, the drawing of the mascot. A few of them read a word of the app, for example to know what
the app's start screen says. So the planner started all 67 for every changed text. On five pull requests of
25 December 2026, from 02:00 to 03:00 in Seoul, four took the step, for 33, 53, 62 and 82 s on a GitHub
machine, and in all four a text was what started it.

## What we did

A changed text now starts the eight test files that read a text or the folders of the texts. A change of
the desktop scripts still starts all 67.

The list is in `scripts/lib/check-rules/i18n.mjs`. A test fails when a desktop test that names a text file
is missing from it.

## What it saved

**Measured** on one computer, processor seconds of the test files: 87 for the 67, 6 for the eight.

**Not measured yet**: the step on GitHub after this change.

## How we know nothing is lost

We replaced the words in all 388 text files, put the files of each language together again, and ran all
67. Five failed. All five are among the eight.

## What it can miss, and when to go back

A desktop test that reaches a text only through another script, and does not name the text's file itself.
No run at fixed times starts all 67 on Linux; the next change of a desktop script does. Go back if one of
them fails there because of a text.

## Where the idea came from

Our own count of the commands of five pull requests.

## Commits or pull requests

The commit that added this file.
