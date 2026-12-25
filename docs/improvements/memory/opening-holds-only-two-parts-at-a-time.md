---
title: "Opening a folder keeps only two parts on the way to the page"
doc_type: improvement
status: current
area: desktop
date: 2026-12-18
result: "not given as one total; the prepared names alone went from 14.1 to 6.2 MiB"
---

# Opening a folder keeps only two parts on the way to the page

## The problem

While a folder of 20,000 notes opened, the main process needed 32 MiB more than afterwards. The
framework keeps each message until the page takes it, so all parts waited there at once. Several
lists of the same folder were alive together.

## What we did

The page says when it has taken a part, and Rust keeps at most two on the way;
`src-tauri/crates/vault-screens/src/open_vault/parts_in_flight.rs` counts them. Lists are made one after another, and
each old one goes as soon as its differences are known. All forms of a name stand in one text with
positions, where each form was its own text before.

## What it saved

The index of names fell from 14.1 to 6.2 MiB and the open folder by 8.3 MiB. The store's writer
needs 16 MiB less at its highest, with a page cache of 4 MiB in place of 16 and the same time for
20,000 notes (2026-12-18).

## What we compared it with

Page caches of 16 and 4 MiB for the store, with equal times. For the messages no other way was
recorded.

## What it can miss, and when to go back

A page that never says it took a part would stop the opening. After 2 s without an answer the rest
is sent as before.

## Where the idea came from

Limits on what is under way are common in network programs.

## Commits or pull requests

Commits `201fe2a555`, `92e720ba23`, `5543b2c26a` and `2fbcf6520c`.
