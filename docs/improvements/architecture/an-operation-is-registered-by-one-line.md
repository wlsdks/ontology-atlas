---
title: "A new operation is one line in one shared file"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "from 6 lines in 2 shared files to 1 line in 1; two branches that each add one no longer need a hand"
---

# A new operation is one line in one shared file

## The problem

[An operation](an-operation-is-written-in-one-place.md) had its own files, and also stood in six lines of
two lists that all others share. Two branches that each added one changed the same places. In the trial
such a merge left seven files in conflict, and no tool settled one of them. Taking an operation out meant
finding all six lines.

## What we did

One line now stands for the operation's module, its entry and its types for the page. The second list is
gone. Git keeps both sides when two branches add a line. `pnpm conflicts:resolve` writes the page's types
again, and joins two new sentences in a language file by their keys.

The first operation of a new domain still changed one long line of the page's `call.ts`, which every
domain shared. Since 2026-12-26 the generated file of a domain adds its own rows to the page's maps, so
no file of the page is edited for it.

## What it saved

A new read touches 3 files, from 4: two of its own and one line. Of the seven files in conflict one is
gone, one is merged by Git and five by the tool. Each way has its own test. The whole merge of the trial
was not repeated.

`call.ts` had changed 34 times in 14 days. A new domain now adds 3 lines in 2 files by hand, from 5 in 3,
counted by running the command on a planted domain.

## What we compared it with

The two lists as they were. The commits name no other way.

## What it can miss, and when to go back

Keeping both sides can bring back a line the other branch took out, or keep one twice. A test names it and
the compiler refuses it. GitHub merges on its own server and may not follow our rule, so the second branch
takes in `main` before it lands.

Two branches that each add a domain still touch the same places of `lib.rs` and `Cargo.toml`. That merge
was not tried.

The tool that formats Rust does not see a file named only by such a line. The format check hands it those
files.

A failure of its own still needs four language files.

## Where the idea came from

The trial of 2026-12-24. Letting Git keep both sides of a list is one of its own settings.

## Commits or pull requests

`2c4a497bd0` and `68c95d9e7d`, on a branch for the next pull request when this was written. Slice S34, parts 2 and 3.
