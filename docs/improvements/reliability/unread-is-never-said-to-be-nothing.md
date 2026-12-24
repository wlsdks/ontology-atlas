---
title: "A screen says there is nothing only after it looked"
doc_type: improvement
status: current
area: product
date: 2026-12-19
result: "not measured; ten screens no longer call an unread answer empty"
---

# A screen says there is nothing only after it looked

## The problem

Ten screens said there was nothing when the answer had not arrived or could not be read. The
documents palette said a word was nowhere in any document while the search index was still being
asked. Changes said a repository had no commits when Git had refused to open it. Each screen had an
`if` for this, but the value it looked at was already an empty list: the refusal was lost earlier.

## What we did

We wrote a test for each screen first, with the real component, and saw it fail. Then we changed the
value, not the sentence. A search inside documents now answers `asking`, `refused` or `answered`
with the state of the index (`src/shared/lib/vault-folder/vault-index/text-search.ts`). The run
history, the list of services and the sign-in check have the same kind of type. Rust tells a
repository Git refused from a folder without one, and names the sources a search did not read.
Each screen keeps a table with one sentence per value, so a new value does not compile without words.

On 2026-12-24 the app's own files followed. A list of folders another program held for a moment was
taken for no list and written over. Now a failed read gives nothing to write with
(`src-tauri/crates/confined-files/src/stored_record.rs`).

## What it saved

Not measured. Three screens that search documents now share one set of sentences.

## What we compared it with

Adding one more condition to each screen. That is what the global search had, and it did not help
the two other screens that use the same hook.

## What it can miss, and when to go back

A text file saved as UTF-16 holds NUL bytes, is read as having no text, and still counts as searched.
If a search often says it could not look, and people cannot act on it, the sentences are wrong, not
the values.

## Where the idea came from

Two lists made by reading the code, then checked by running every claim.

## Commits or pull requests

The branch `fix/unread-and-words`.
