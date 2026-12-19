---
title: "A change that makes a check weaker is named to its reviewer"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "46 places named in a change of 334 files"
---

# A change that makes a check weaker is named to its reviewer

## The problem

The shortest way to a green run is to change the check. In a review of 300 files nobody sees it.

## What we did

`pnpm review:facts` reads the difference and lists test cases that are gone, tests and rules that
were switched off, lists of allowed exceptions that grew, expected numbers that moved (old and new
value), and a check edited beside the code it checks. It is `scripts/harness/review-facts.mjs`. The
reviewer starts from that list.

## What it saved

On a branch of 334 files it named 46 places (2026-12-19). How many of them were wrong was not
counted.

## What we compared it with

A test that fails on such places, refused: most of them are right, so people would switch it off by
habit.

## What it can miss, and when to go back

An assertion replaced by a weaker one of another form. The reviewer still has to read the tests.

## Where the idea came from

Anthropic, [how the Claude Code team thinks about
verification](https://claude.dev/blog/how-the-claude-code-team-thinks-about-verification/).

## Commits or pull requests

Commit `dbd3c63165`.
