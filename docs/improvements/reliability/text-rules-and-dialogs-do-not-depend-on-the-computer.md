---
title: "Sorting and questions work the same on every computer"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "75 sorts and case changes now name their language; a Delete that never asked works again"
---

# Sorting and questions work the same on every computer

## The problem

Of 95 past defects we studied, 10 came from a difference between platforms. A sort or a change of
case that names no language follows the computer it runs on. On a Korean Mac, choosing a mention in
a note wrote relations in an order that our own folder check then complained about. The window of
the installed app also does not show the browser's own question box and answers no, so a Delete
button that used it did nothing there.

## What we did

Two errors in the source check for `src/`. `text-locale/names-its-locale`, our own few lines in
`eslint.config.mjs`, refuses a sort or a change of case that names no language. ESLint's `no-alert`
refuses the browser's question boxes. `compareText` gives ids, paths and dates one fixed order, the
one the Rust side also uses; `nameOrder(locale)` sorts names in the language of the screen.

## What it saved

75 calls in 51 files named no language, and one question box was left, in the project form. A test
holds a wrong example of each kind and fails when the rule stops seeing it (2026-12-19).

## What we compared it with

A pattern in `no-restricted-syntax`: a later block of the configuration replaces the whole list, so
the rule would stop in some folders without a word. A search by text also reads comments.

## What it can miss, and when to go back

`sort()` without an order, which is the same everywhere but reads oddly in a list of names, and
dates or numbers formatted without a language.

## Where the idea came from

Our own study of past defects. ESLint is MIT.

## Commits or pull requests

Commits `7900089f82`, `2e04f059b5`, `f3696842ce` and `00fa8de79e`.
