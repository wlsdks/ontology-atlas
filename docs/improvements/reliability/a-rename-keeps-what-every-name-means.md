---
title: "A rename keeps what every name means"
doc_type: improvement
status: current
area: ontology-model
date: 2027-01-01
result: "four of four planted renames damaged a relation or a code path before, none after"
---

# A rename keeps what every name means

## The problem

Notes name each other by a short name, such as `[auth]` for `capabilities/auth`, as long as only one
note has it. A rename moved such names by a rule of its own: whatever ended like the old name got the
new ending. No reader follows that rule, so a rename could change or lose relations without a word:

- `capabilities/auth` became `capabilities/login` while `domains/login` stood there. `[auth]` became
  `[login]`, which then named both notes and so neither.
- A capability was called `checkout`, and the code folder `src/checkout` in a list was renamed with it.
- `x/billing` stayed as it was and led nowhere, because another `billing` stood elsewhere.

## What we did

The rename asks the same index that every reader asks, once for the folder as it is and once as it
will be. A name that meant the moved note is moved, and stays short only while it still means that note
alone. A short name of another note that the new name would take is written whole, in the moved note as
well. Agents and the editor of the app share the rule
(`src-tauri/crates/vault-edit/src/backlink_rewrite.rs`).

## What it saved

Four planted folders, one for each way, were renamed through the agent server of 2.23.0 and the new one
(2027-01-01). Before, each lost or changed a relation or a path; after, none did. A test now goes through
every rename and merge in folders of up to three notes and compares what each name means.

## What we compared it with

Refusing a rename that makes a name ambiguous. It is safe, but it stops a person for something the
program can write out itself.

## What it can miss, and when to go back

A bare `[[login]]` in the text of another note is not written whole when the new name takes it, because
the pages of `wiki/` read such links from their own folder. A note with unsaved words in the editor does
not get the rule for its own relations.

## Where the idea came from

Following one short name through the rename and then through the reader.

## Commits or pull requests

The pull request that adds this file.
