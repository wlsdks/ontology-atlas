---
title: "A guard reads an agent's command as the shell does"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "20 of 20 hidden spellings are refused; before it was none, and each guard starts in 45 ms, not 150"
---

# A guard reads an agent's command as the shell does

## The problem

Three guards read each shell command before an agent runs it. They refuse a skipped commit hook, a
push that overwrites others' work, a push to `main`, a merge by hand and a package publish. Two of
them searched the line for a pattern. A quote, a grouped option such as `-nm`, an option before the
verb, or `bash -c` hid the same command: 14 such spellings passed. The third guard split the line
into words, but a comment or a loop hid six more.

## What we did

One reader splits a command into the programs it starts and the words each one gets. It looks through
quotes, wrappers, `bash -c`, pipes into a shell and here-documents. All three guards and the guard
for web pages use it. The old patterns stay beneath it, so nothing they refused can pass. The code is
in `scripts/lib/guards/`.

The Git guard also follows `cd` and reads the folder's repository and branch. So it refuses switching
our hooks off through Git's settings, and a plain `git push` while `main` is checked out.

## What it saved

All 20 spellings are refused. On more than 57,000 commands recorded in this repository's agent sessions, none
that was refused before passes now. 24 more are refused: 15 resets, pushes to `main` and package
builds, and 9 that switch hooks off in a scratch repository. One guard starts in 35 to 45 ms instead of 111 to 154 (the middle of
40 starts, twice, on a busy Mac with 18 cores), because it starts one program and not five or more.

## What we compared it with

Moving the publish guard's Python reader into a shared file. It missed the six spellings above, and a
better reader in JavaScript was already in use.

## What it can miss, and when to go back

A program that starts Git itself, a command typed into another terminal, and a folder or a name only the
shell knows. Look again if it refuses a command that only mentions one.

## Where the idea came from

The guard for web pages, which already read commands this way.

## Commits or pull requests

The commit that adds this file.
