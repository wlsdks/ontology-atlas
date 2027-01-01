---
title: "A style value or a text that no screen reads is refused"
doc_type: improvement
status: current
area: process
date: 2026-12-19
result: "23 style values and 87 texts had stayed behind unseen"
---

# A style value or a text that no screen reads is refused

## The problem

A tool tells us which code nobody imports. A style value or a text of the app is not imported. It is
read by its name, and the name is often put together while the app runs. 23 style values and 87
texts had outlived their screens.

## What we did

Two contract tests, `unread-token` and `unread-message-keys`, list everything that is declared and
look for a reader in the code: the name itself, a style class made from it, or a composed name whose
open places hold words the code uses. A text written ahead of its screen is listed under the
specification that plans it.

## What it saved

The tests take 0.2 and 2.4 s. A planted style value and a planted text each make their test fail. A
name that stands only in a comment or a test does not count as a reader (2026-12-19).

## What we compared it with

Searching for the last word of a text's name, refused: every name passed, since a word like `title`
stands somewhere. Letting the type checker alone know all names, refused: it cannot follow a composed one
whose gap is any string.

## What it can miss, and when to go back

An unused text whose words still appear in a composed name, for example for a state that no code
sets any more.

A name read from a table, or by a function that is handed its translator, still counts for every
part of the catalogue that has the same last word. Until 2026-12-24 every name did: `questionLabel`
of the library also excused a dead `questionLabel` of the pull request list. Where a file says which
part of the catalogue it reads, a name now counts for that part alone. That found 22 more unread
texts, removed in all four languages.

Until 2027-01-01 a composed name also excused any word the code has somewhere: `list.${standing}` excused
`list.folderEmpty` of a feature that had been taken out, because `folder` and `empty` are words of other
code. The type checker knows that `standing` is one of a few values, so such a name now reads those values alone;
480 of 527 composed names have such a type. A removal replayed without its texts had passed; now ten of its
eleven texts are named. It found 14 more unread texts, removed in all four languages, and the hint of a check that
ran too long, which was written and never shown. The test takes 4.5 to 6 s where it took 2.2 s.

## Where the idea came from

[knip](https://github.com/webpro-nl/knip), ISC, does this for imports; the rest is our own.

## Commits or pull requests

Commits `b349f6dad4`, `3ea653861c` and `006c8af0fa`.
