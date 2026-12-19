---
title: "Parallel work joins in one branch before it reaches main"
doc_type: improvement
status: current
area: process
date: 2026-11-21
result: "one CI run for a group of changes, where there was one for each"
---

# Parallel work joins in one branch before it reaches main

## The problem

Several agents work on parts of one larger change. Each part had its own pull request and its own
full run in CI, and the day went into waiting. On the own computer, ten agents each ran every check
at the same time: a machine with 12 cores reached a load of 104, and checks failed because they ran
out of time.

## What we did

The parts are merged one after another into one branch, without CI. Each worker runs only light
checks. The slow ones run once on the joined branch, which then becomes one pull request.
`scripts/landing/integration.mjs` gives the next step and its checks.

## What it saved

The load of 104 is from 2026-11-21. The time saved was not measured.

## What we compared it with

A queue that tests and merges pull requests one after another, which we had used. It stayed as a
fallback.

## What it can miss, and when to go back

A fault between two parts shows late, in the joined branch, and somebody has to find which part it
came from. Each part keeps its own merge commit, so that it can be found and taken out.

## Where the idea came from

Our own experience.

## Commits or pull requests

Commit `a58bfce774`.
