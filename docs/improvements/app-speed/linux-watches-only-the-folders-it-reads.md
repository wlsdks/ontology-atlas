---
title: On Linux, Atlas watches only the folders it reads
doc_type: improvement
status: current
area: release
date: 2026-12-25
result: "a repository opened before it has a map takes 1,892 watched folders where it took 26,635, and a build in it costs the app 0 to 30 ms where it cost 410 to 680"
---

# On Linux, Atlas watches only the folders it reads

## The problem

macOS and Windows watch a folder with everything below it by one request. Linux has no such request:
the library walks the tree and asks the kernel for each folder. Atlas asked for the whole open folder.
Where that is a repository with no map yet, it held a watch on every folder of `node_modules`, `.git`
and a build's output, none of which it reads. The kernel gives each person a limited number of
watches, shared with their editor, and each file a build wrote there woke the app for nothing.

## What we did

On Linux the app walks the folder by the rule its own reading uses and watches those folders one by
one, with `.ontology-atlas` and `.codex`, whose files it reads too. When a folder is made, renamed or
removed, or a cache tag comes or goes, it corrects the list before it tells anybody of the change
(`src-tauri/crates/granted-vault/src/watch/read_folders.rs`).

## What it saved

Measured on 2026-12-25 in the app, a debug build of main and of this change, on Ubuntu 24.04 on Arm in
a virtual machine of an Apple computer. The folder was a copy of this repository's 26,643 folders with
its map taken out. Three rounds before, four after.

| | Before | After |
|---|---|---|
| Folders watched | 26,635 | 1,892 |
| The app's processor time while 40,000 files were written in `target` and `node_modules` | 680, 410 and 440 ms | 30, 0, 10 and 10 ms |

Starting the watch took 550 to 560 ms of processor time and now takes 20 to 50, in a small program with
the same library.

**A repository that has its map saves nothing.** Atlas then watches the map's folder alone: 8 folders
here, before and after.

## What we compared it with

Not following links halved the start and left every other figure as it was. Raising the kernel's limit
needs the administrator's password and leaves the notices.

## What it can miss, and when to go back

A note written into `build`, `dist` or `out` no longer refreshes the line that names such folders at
once, and a change behind a `.codex` or `.ontology-atlas` that is a link waits too; the comparison
every 60 seconds finds both. If a change in a folder Atlas reads is ever seen only
after that minute, this is the first place to look.

## Where the idea came from

The two ways of watching are described in the documentation of `notify` and in `man inotify`.

## Commits or pull requests

The commit that adds this file.
