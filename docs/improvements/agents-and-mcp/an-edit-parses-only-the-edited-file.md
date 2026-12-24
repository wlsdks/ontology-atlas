---
title: "After an edit the agent server parses only the edited file"
doc_type: improvement
status: current
area: mcp
date: 2026-12-24
result: "a check after a one-line edit: from 3.75 s of processor time to 1.02 on this repository"
---

# After an edit the agent server parses only the edited file

## The problem

Every agent session runs its own server, and several work at once. One changed source file made the
next check parse the imports of the whole repository again, and a new commit made it read every file
from the start. The list of imports was made anew at each call, even when nothing had changed.

## What we did

What a file imports depends on its text, its language and, for Java and Kotlin, its name. The server
now keeps each result under the hash of the text, so an edit, a commit or another branch needs no
special care: a known text has a known result. The survey compares hashes the same way where Git
cannot say that a file is unchanged. The code is in
`src-tauri/crates/source-scan/src/kept_readings.rs` and
`src-tauri/crates/repository-survey/src/unit_collection.rs`.

## What it saved

Processor time of the server for one call, the middle of three runs on an 18-core Mac in use
(2026-12-24):

| Call | Before | After |
|---|---|---|
| Check after a one-line edit | 3.75 s | 1.02 s |
| Check after a commit | 6.60 s | 2.21 s |
| List of imports, repeated | 2.97 s | 0.52 s |

The first check costs the same. Memory after all calls was 142 MB before and 153 MB after, one run
each. Git's own processes are not counted.

## What we compared it with

Clearing the kept results of files Git names as changed. It needs a rule for each way a file can
change, and a commit defeats it.

## What it can miss, and when to go back

Every file is still opened to hash it, which is most of what remains. Up to 20,000 results stay;
past that, those the last scan did not use are dropped.

## Where the idea came from

Build tools that name a result by the hash of its input.

## Commits or pull requests

The pull request that added this file has the figures of each run.
