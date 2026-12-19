---
title: "The first search through all texts does less work for each letter"
doc_type: improvement
status: current
area: mcp
date: 2026-12-13
result: "50,000 notes: from 3.6 to 5 s of processor time to about 1.3 to 1.4 s"
---

# The first search through all texts does less work for each letter

## The problem

The first search in a session has to read every note that might contain the words. For 50,000 notes
it took 3.6 to 5 s of processor time. Little of that was reading.

## What we did

Five steps in one day, each found by recording where the time went. The header of a note is no
longer parsed only to find where the text begins. The fingerprint of a text is made in one pass.
Plain letters are copied in blocks when changing to lower case. A text that cannot change under
Unicode's normal form is not put through it, which covers Korean and English texts. A test proves
for every character in question that this is so.

## What it saved

3.6 to 5 s at first, 2.0 to 2.8 s after the first step, at the end 1,320 ms for an English folder
and 1,410 ms for a mixed one (2026-12-13, processor time).

## What we compared it with

The standard library's own conversion, which looks up every character. It is still used for the one
Greek letter whose form depends on its neighbours.

## What it can miss, and when to go back

The first search still reads the notes it cannot rule out, so its time grows with the folder. A
change to a newer Unicode version runs the test for the normal form again.

## Where the idea came from

Our own profiles; the rule for the normal form is [Unicode Annex
15](https://unicode.org/reports/tr15/).

## Commits or pull requests

Commits `45763736e5`, `a4c72b9236`, `56846f9561`, `97f4df313d` and `45aa5187ce`.
