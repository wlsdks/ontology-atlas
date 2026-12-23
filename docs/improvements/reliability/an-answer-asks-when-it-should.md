---
title: A saved answer asks for a review only when something about it moved
doc_type: improvement
status: current
area: library
date: 2026-12-24
result: "a new file on another subject marks 173 of 1,291 unrelated answers instead of all of them, and every related one"
---

# A saved answer asks for a review only when something about it moved

## The problem

Every file added to a folder marked every saved answer. A staff phone list asked for the refund
answer to be read again, so the mark said nothing and people learned to pass over it.

## What we did

An answer is marked when a source it cites changed or is gone, when a wiki page it links was
written again, or when a new or changed source is about its question. The folder's own search
decides the last one: one passage covers a quarter of the question, rare words weighing more, or
two passages share a word with it (one, where the file has only one). When words cannot judge a file (a PDF, a picture, another
alphabet) the answer is marked: a miss is worse than a mark too many. No model is asked.
`src-tauri/crates/folder-answers/src/library/answer_reviews.rs` and `source_words.rs` hold it.

## What it saved

Before, 1,291 of 1,291 unrelated pairs of a source and a question were marked; now 173 (13 in 100).
All 21 related pairs are still marked. Counted on 2026-12-24 by the test
`the_cut_off_finds_the_sources_about_a_question`, on the repository's cold-chain folder.

## What we compared it with

A coverage cut alone missed related pairs: 6 of 16, 10 of 21 and 4 of 19 on three folders. Any
shared word found the same pairs as the rule we chose, but marked 505 of 2,604 unrelated ones
where the rule marks 176.

## What it can miss, and when to go back

Where every document is about one shop, up to 48 in 100 unrelated files still mark an answer. A
question of two or three words is marked for one shared word. Two languages in one alphabet are not
told apart. Go back if people report a related file that marked nothing.

## Where the idea came from

The wiki drawing of 2026-12-23 asked for it. The weighing is the question desk's own.

## Commits or pull requests

The commit that adds this file.
