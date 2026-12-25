---
title: "After an edit the agent server opens only the edited file"
doc_type: improvement
status: current
area: mcp
date: 2026-12-24
result: "a check after a one-line edit: from 3.75 s of processor time to 0.75 on this repository"
---

# After an edit the agent server opens only the edited file

## The problem

Every agent session runs its own server, and several work at once. One changed source file made the
next check parse the imports of the whole repository again, and a new commit made it read every file
from the start. The list of imports was made anew at each call, even when nothing had changed.

## What we did

Three things, in this order.

1. What a file imports depends on its text, its language and, for Java and Kotlin, its name. The
   server keeps each result under the hash of the text, so an edit, a commit or another branch needs
   no special care (`src-tauri/crates/source-scan/src/kept_readings.rs`).
2. A file whose inode, size and times are those it was read under is not opened. The survey does the
   same (`src-tauri/crates/repository-survey/src/unit_collection.rs`).
3. Each file's real place was asked of the system name by name. Now a folder is listed once and
   answers for the plain files in it. Links and doubtful spellings still go to the system
   (`src-tauri/crates/confined-files/src/resolved_places.rs`).

## What it saved

Processor time of the server for one call on this repository, on an 18-core Mac in use (2026-12-24).
The middle of three runs for the first two columns and of five for the last:

| Call | Before | Step 1 | All steps |
|---|---|---|---|
| Check after a one-line edit | 3.75 s | 1.02 s | 0.75 s |
| Check after a commit | 6.60 s | 2.21 s | 0.89 s |
| List of imports, repeated | 2.97 s | 0.52 s | 0.21 s |

The first check costs about the same. Memory after all calls was 142 MB before and 147 MB after.
Git's own processes are not counted.

## What we compared it with

Clearing the kept results of files Git names as changed. It needs a rule for each way a file can
change, and a commit defeats it.

## What it can miss, and when to go back

A file written twice within two seconds may keep its times, so one changed that recently is always
opened. A file that appears during a call may be missed by that call. Steps 2 and 3 do not
apply on Windows, nor step 2 on a volume whose change time proves nothing, such as exFAT.

A listing makes a place older than the read that trusts it, so a file or folder could be swapped for
a link in between. The open therefore refuses a link anywhere on the way. A review found the one read
that did not, and it returned a file from outside the folder; a test now swaps both. Up to 50,000
results stay, one scan at its most; past that, those used longest ago are dropped. It was 20,000, and
a scan of 100 files then cost the next one of 50,000 every result: 3.0 s, where it takes 0.8 s now.
The 50,000 hold 41 MiB (generated files of nine imports each).

## Where the idea came from

Build tools that name a result by the hash of its input.

## Commits or pull requests

Pull request #5141 for step 1; the one that added steps 2 and 3 has the figures of each run.
