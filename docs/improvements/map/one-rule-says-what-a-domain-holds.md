---
title: "One rule says what a domain holds"
doc_type: improvement
status: current
area: map
date: 2026-12-19
result: "the map, hex board, index, opened domain and project page read one answer; no number moved in our own two folders"
---

# One rule says what a domain holds

## The problem

A domain had two sizes. The map, its side panel and the hex board counted what a domain holds directly.
The list beside the map, the opened domain and the project page counted every level down. A person read
"2 capabilities" beside a list of three. When two files listed the same concept, some screens gave it to
the first domain by name and others to the first file, and none asked the concept's own file first.

## What we did

The code that reads the folder decides once which file holds each concept and marks every other list. All
screens read the mark. The concept's own `domain:` line decides its domain; inside that domain, the
capability that lists it still holds it. A domain then counts every level down. The rule is written in
`docs/ONTOLOGY-ATLAS-SPEC.md`, section 4; the code is `src-tauri/crates/open-folder/src/holders.rs`. The
older copies of the choice that these screens used, in Rust and in TypeScript, were removed.

## What it saved

One test now asks every one of these screens about the same folders and fails when two numbers differ. On
our own ontology (84 concepts) and the storefront sample (124), no count, domain or hex tile changed, measured before and after
on 2026-12-19: neither folder has a nested capability or a list that contradicts a concept's own domain.

## What we compared it with

Reading a concept's `domain:` as its direct holder. It is a smaller change, but every element would leave
the capability that lists it, and the map would lose a level.

## What it can miss, and when to go back

If a folder's `domain:` lines are old and its lists are right, the rule picks the old answer. Go back to
the first list only if such folders turn out to be common. A branch opened on the map still draws every
concept its root lists, also one that another domain holds, and its label counts what it draws.

## Where the idea came from

Our own screens, compared by one test (`every-surface-answers-one-folder-alike.md`). No outside text.

## Commits or pull requests

The commit that adds this page.
