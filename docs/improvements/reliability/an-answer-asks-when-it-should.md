---
title: A saved answer asks for a review only when something about it moved
doc_type: improvement
status: current
area: library
date: 2026-12-24
result: "a new file that shares no word with the question marks nothing, and a line that contradicts an answer marks it wherever it stands if it shares a word"
---

# A saved answer asks for a review only when something about it moved

## The problem

Every file added to a folder marked every saved answer. A notice about a dinner asked for the refund
answer to be read again, so the mark said nothing and people learned to pass over it.

## What we did

An answer is marked when a source it cites changed or is gone, when a wiki page it links was written
again, or when one line of a new or changed source holds a word of its question. Asking words such as
*how long* do not count, in English or Korean, and an English word counts in any of its endings. In a folder of
12 sources or more, a word that stands in more than nine in ten of them does not count either, as long
as a rarer word of the question stands in a source the answer cites. A file words cannot judge (a PDF,
a picture, another alphabet) marks the answer. No model is asked. A source's time is compared with the
moment the answer records, so an edit a second later is seen.
`src-tauri/crates/folder-answers/src/library/answer_reviews.rs` and `source_words.rs` hold it.

## What it saved

Counted on 2026-12-24. The first rule asked one passage to cover a quarter of the question, or two
passages to share a word with it, so the same line was lost once the file said anything else.

| | Quarter of the question | Any shared word | The rule now |
|---|---|---|---|
| Related sources found, cold-chain folder | 21 of 21 | 21 of 21 | 21 of 21 |
| Unrelated ones marked, cold-chain folder | 176 of 2,604 | 505 of 2,604 | 387 of 2,604 |
| Unrelated ones marked, two small shops | 10 of 70 | 26 of 70 | 25 of 70 |
| Unrelated ones marked, two sample stores | 304 of 973 | 385 of 973 | 380 of 973 |
| Contradicting lines found, alone in a file | 34 of 43 | 34 of 43 | 34 of 43 |
| The same after one unrelated line | 16 of 43 | 34 of 43 | 34 of 43 |
| The same inside a note of ten other lines | 18 of 43 | 34 of 43 | 34 of 43 |
| Shelf notes marked where every file says *refund* | 20 of 56 | 56 of 56 | 42 of 56 |

The cold-chain row counts words alone; five of the 21 are in the other language and are marked for
that. The lines are in `src-tauri/crates/folder-answers/src/library/tests/contradictions.rs`.

## What we compared it with

Leaving out a word that stands in four in ten sources marked 86 fewer unrelated files in the sample
stores, but lost three more contradicting lines: the common word, such as *order* in a shop, was the
only one they shared. A miss is worse than a mark too many, so the share is nine in ten.

## What it can miss, and when to go back

**A source that says it in other words is not found.** *The money goes back within
7 working days* shares no word with *How long does a refund take?*, in English or in Korean, and
eight of the 43 lines are like it. A ninth shares
only the word nearly every file of its folder has. In a folder about one subject four to six in
ten unrelated files still mark an answer, so the mark says that a source came in, never that the answer is
wrong. After a folder is copied its files have new times, and an edit within a minute of the copy to a
source the answer does not cite is not seen. Go back if people report a source that contradicted an
answer and marked nothing.

## Where the idea came from

The wiki drawing of 2026-12-23 asked for it. An independent review found that the first rule lost a
line in a longer file.

## Commits or pull requests

The commit that adds this file, and the one that replaced its first rule on the same day.
