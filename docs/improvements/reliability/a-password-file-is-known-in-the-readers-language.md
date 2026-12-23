---
title: "A password file is recognised by its Korean, Japanese or Chinese name too"
doc_type: improvement
status: current
area: library
date: 2026-12-24
result: "a file named with the Korean word for password is no longer offered as a source or read by an agent without asking"
---

# A password file is recognised by its Korean, Japanese or Chinese name too

## The problem

Atlas offers the documents it finds in a folder as sources for the wiki, and leaves out files whose
name reads like a password or a key. The words it knew were English. In a folder with a file
whose name was the Korean word for "password", Atlas offered it with the others, and **Copy all as sources** would have
copied it where an agent reads it later. The two lists that hold an agent back from such files had
the same gap.

## What we did

The words for a password or a key in Korean, Japanese and Chinese live in one place,
`src-tauri/crates/name-match/src/secret_words.rs`. Finding and dropping documents, the check that
lets an agent look into the project without a card, and the files Claude may not read all use it.
**Add files** now refuses such a file and says why, as dropping it already did.
macOS can store Hangul and kana as separate letters, so a name is composed before it is compared.

## What it saved

In the built app, before the change, that file stood first among three documents offered. The
tests now refuse it in both spellings, and still accept a Korean "cryptocurrency
report", whose first two syllables are also a word for password.

## What we compared it with

Matching the words anywhere in a name is simpler, and was our first version. The review showed that a
short Korean word for password also stands inside "equipment number", so an ordinary list would have
been refused. Each short word now carries the letters that make another word of it.
