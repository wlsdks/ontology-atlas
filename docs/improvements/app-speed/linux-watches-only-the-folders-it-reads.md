---
title: On Linux, Atlas watches only the folders it reads
doc_type: improvement
status: current
area: release
date: 2026-12-25
result: "this repository takes 1,896 watched folders where it took 26,643, and a build beside the notes sends the app no notice where it sent 229,300"
---

# On Linux, Atlas watches only the folders it reads

## The problem

macOS and Windows watch a folder with everything below it by one request. Linux has no such request:
the library walks the tree and asks the kernel for each folder. Atlas asked for the whole open
folder, so it held a watch on every folder of `node_modules`, `.git` and a build's output, none of
which it reads. The kernel gives each person a limited number of watches, shared with their editor.
Each file a build wrote there woke the app several times, and each notice was then thrown away.

## What we did

On Linux the app walks the folder by the rule its own reading uses and watches those folders one by
one, with `.ontology-atlas` and `.codex`, whose files it reads too. When a folder is made, renamed or
removed, or a cache tag comes or goes, it corrects the list before it tells anybody of the change
(`src-tauri/src/vault/watch/read_folders.rs`).

## What it saved

Measured on 2026-12-25 with this repository's 26,643 folders and 3,073 links, without the files'
contents, in Debian on Arm in a virtual machine of an Apple computer, by a small program with the
same library (notify 9.0.1). Three runs for the start, one for the build.

| | Whole folder | Folders it reads |
|---|---|---|
| Folders watched | 26,643 | 1,896 |
| Processor time to start | 550 to 560 ms | 20 to 50 ms |
| Memory of that program | 39 to 40 MB | 3.7 MB |
| Notices while 40,000 files are written in `target` and `node_modules` | 229,300 | 0 |
| Processor time for them | 440 ms | 0 ms |

The time on the clock went from 0.39 s to between 0.02 and 0.33 s.

## What we compared it with

Not following links halved the start and left every other figure as it was. Raising the kernel's limit
needs the administrator's password and leaves the notices.

## What it can miss, and when to go back

A note written into `build`, `dist` or `out` no longer refreshes the line that names such folders at
once; the comparison every 60 seconds does. If a change in a folder Atlas reads is ever seen only
after that minute, this is the first place to look.

## Where the idea came from

The two ways of watching are described in the documentation of `notify` and in `man inotify`.

## Commits or pull requests

The commit that adds this file.
