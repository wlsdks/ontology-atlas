---
title: "A folder of thousands of notes gets its dates in one question"
doc_type: improvement
status: current
area: git
date: 2026-12-22
result: "5,000 notes in one folder: from no dates after two minutes to all of them in about 1 s"
---

# A folder of thousands of notes gets its dates in one question

## The problem

The app dates every note by Git. It asked for 512 notes by name at a time. Git compares each file of a
changed folder with each name it was given, so for notes that lie in one folder the work grows with
their square. A folder of 5,000 notes passed our limit of two minutes for one Git run, and the notes
were then dated by their files.

## What we did

A folder that holds more wanted notes than one question takes is asked for by its own name, and the
answer is read once for all of them (`date_crowded_folders` in
`src-tauri/crates/source-scan/src/path_dating.rs`). The nightly map check already had this rule; the
app now uses the same one. The map also no longer waits for the date of a note that cites no code
(`src-tauri/crates/vault-screens/src/open_vault/evidence.rs`).

## What it saved

A made-up repository with 5,000 notes in one folder and 3,000 commits, on the owner's Mac while other
work ran:

| | Processor time | Result |
|---|---|---|
| Before, ten questions, two runs | 89 and 91 s | stopped at 120 s, not all dated |
| Before, one question of 512 notes | 7.5 s | 512 dated |
| After, three runs | 0.90 to 0.96 s | 5,000 dated |

The 512 dates were the same both ways.

## What we compared it with

More notes in each question: the square stays. Keeping the answer does not help the first read or the
one after a commit, which this is about.

## What it can miss, and when to go back

A folder with so long a history that it cannot be read whole is asked by name as before. Notes spread
over many folders of fewer than 512 notes gain nothing.

## Where the idea came from

The nightly map check, where 12,000 notes had passed its limit
([the dates that are kept](commit-dates-are-kept-until-history-changes.md)).

## Commits or pull requests

The commit that adds this file.
