---
title: A source is one file however its name is stored
doc_type: improvement
status: current
area: library
date: 2026-12-24
result: "a page and a file agree in all four pairings of composed and decomposed names; before, two of the four said the source was missing"
---

# A source is one file however its name is stored

## The problem

macOS tools often store a Korean or accented file name decomposed (NFD): the letters of a syllable
one by one. People and agents write the composed form (NFC). The two look the same and are different
bytes. The app's folder list composed names and its page check did not, while the agent tools' check
did the reverse. So a page that copied the name from a directory listing was told by the app that its
source was missing, and a page that typed it was told so by the agent's own check. In one trial the agent
wrote a program to respell its citations and asked for permission to run it.

## What we did

A name is compared composed on both sides, in one place each: where a page's citations are read
(`src-tauri/crates/wiki-pages/src/page_check.rs`), where the folder is listed, and where an agent's
path is taken in. A file is then opened by the spelling the disk has, which
`src-tauri/crates/confined-files/src/composed_name.rs` looks up once per folder and request. Copies
Atlas brings in are stored composed. A disk that keeps both spellings can hold two files with one name;
Atlas reads neither and says to rename one.

## What it saved

Counted on 2026-12-24. The first two columns are read from the code before the change; the last is what
the test `a_page_finds_its_source_in_either_form_of_the_name` and its like for the agent's reader hold.

| File on disk | Name in the page | The app before | The agent's check before | Both now |
|---|---|---|---|---|
| composed | composed | found | found | found |
| composed | decomposed | missing | missing | found |
| decomposed | composed | found | missing | found |
| decomposed | decomposed | missing | found | found |

## What would make us go back

A folder where the two spellings are meant to be two files. Atlas then reads neither, which is a loss
only there.

## Where the idea came from

A trial of the wiki with a real agent on 2026-12-24 met the fault. Unicode Standard Annex 15 defines the
two forms and says that text is compared after both sides are normalized. The rule and the code are our
own.

## Commits or pull requests

The commit that adds this file.
