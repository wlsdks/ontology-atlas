---
title: "A commit made in a terminal shows on the map within three seconds"
doc_type: improvement
status: current
area: map
date: 2026-12-24
result: "2.1 and 3.0 seconds in two tries; it was up to 60 seconds before"
---

# A commit made in a terminal shows on the map within three seconds

## The problem

The map and Review say which concepts may be out of date because their code changed later. That
depends on Git history. A commit changes no note, so the watcher on the open folder says nothing of
it. The app looked at Git again once a minute, or when its window got the focus. Someone who kept the
app beside a terminal saw old counts. In one try Review said 3 while an automation that had just run
said 8, and the link from one led to the other.

## What we did

Git writes `HEAD` and `logs/HEAD` in the checkout's own folder when a commit or a checkout moves
history. Every 1.5 seconds, while the window is visible, the app reads the time and size of those
files. It opens none of them. When they changed and then stayed the same for one round, it looks at
Git again. An automation that checks the map also has Git looked at again when it starts. The code is
in `src-tauri/crates/vault-screens/src/open_vault/history_stamp.rs` and `TauriVaultHistoryBridge.tsx`.

Work keeps its own list of worktrees and has a stamp of its own for it, which already read more files.
Since 2026-12-31 that stamp also reads `reftable/tables.list`. In a repository of Git's newer
reference format a commit writes no other file the stamp looks at, so Work showed it only once the
held list ran out, after up to 60 seconds. A test commits in such a repository, in the main checkout
and in a linked worktree, and fails without that file. How long it takes in the app was not measured.

## What it saved

In the built app, with a project of 128 notes, two commits showed 2.1 and 3.0 seconds after they were
made. The limit before was 60 seconds.

## What we compared it with

A second file watcher on the same files. We built it first and it was faster, but the review found
four faults: on Linux Git's own reading of `HEAD` wakes it, so the app would never rest; on Windows
an open handle keeps the repository from being renamed; the log folder of a new repository does not
exist yet, so the second commit was missed; and two folders opened quickly could leave the wrong one
watched. Reading three file times has none of these.

## What it can miss, and when to go back

An edit of code that is not committed is still found by the look each minute. A repository connected
while the folder is open is found within a minute. On a slow network disk the reads may cost more; we
did not measure one.

## Where the idea came from

Using the app beside a terminal, and our own reading of what Git writes.

## Commits or pull requests

Branch `fix/commits-seen-at-once`; for Work's list, `fix/one-worktree-lookup`.
