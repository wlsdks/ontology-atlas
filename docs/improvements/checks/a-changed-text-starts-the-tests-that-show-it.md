---
title: "A changed text starts the tests that show it"
doc_type: improvement
status: current
area: process
date: 2026-12-25
result: "calculated: one edited text file in English starts 1.2 machine minutes of tests on average instead of 4.7"
---

# A changed text starts the tests that show it

## The problem

The words of the app are in 95 files for each language, one for each part of the app. Before a test
runs, the files of a language are put together into one, and most tests of a screen import that one. So
to the planner every test of a screen used every text: a changed word on the Automations page started
246 test files, nearly all of other screens.

## What we did

A module asks for the words of its part by name, such as `useTranslations('automations')`. When a change
edits a text file the base has too, the planner now takes the tests that import the words of that
language and also reach a module asking for that part. The run is given those tests by name.

Some modules do not write the name down: it is in a variable, or a test goes through all words. They
count as asking for every part. A new, deleted or moved text file, a new language and a change of
the script that puts the files together start what they started before.

The rule is `scripts/lib/import-graph/message-readers.mjs`.

## What it saved

**Calculated** from the stored seconds of each test file, with 2.5 tests at once on a GitHub machine:

| One edited file in English | Before | Now |
|---|---|---|
| The Automations page | 4.65 min | 0.43 min |
| Average of the 95 | 4.66 min | 1.18 min |
| The middle one of the 95 | 4.65 min | 0.44 min |
| The most used (the names of the pages) | 4.65 min | 4.50 min |

Of 107 pull request heads checked on 24 December 2026, 52 edited a text. The tests of all 107 would
have taken 506 machine minutes instead of 546. The saving is small beside
the figures above because most of those changes also edited code that starts the same tests.

**Measured** on one computer: we changed every word of 15 parts, one part at a time in all four
languages, and ran each time all the tests the old rule starts (302 to 340 files). 124 test files failed
over the 15 runs, and every one is among those the new rule starts. One part made no test fail, so it shows
nothing. Without the rule for names that are not written down, one of the failures would have been missed.
For the Automations page the run started the 50 planned files and 3 more, which the old rule starts too.

## What we compared it with

Reading the names with the TypeScript parser: exact, but the planner runs before anything is installed.
We used it once to check the rule: it found the same names in all 1,393 calls and 611 direct uses.

Giving the run the asking modules instead of the tests: it would start tests that reach such a module
and never load its words. For the names of the pages that is 196 more test files.

## What it can miss, and when to go back

Words that reach a screen by a way that names neither the library's functions nor the file. The whole run
on `main` is the net behind it. Go back if it finds such a test.

At least 0.35 minutes start for any text, because about 40 tests go through all words or read the
folder of the texts themselves.

## Where the idea came from

Our own count of what one changed word starts.

## Commits or pull requests

The commit that added this file.
