---
title: "A commit does not wait for the network"
doc_type: improvement
status: current
area: git
date: 2026-12-25
result: "Fetch and Pull connect once in place of twice; time not measured"
---

# A commit does not wait for the network

## The problem

Changes of a repository had begun to [take turns](only-a-change-with-no-way-back-needs-the-door.md). A slow
remote, the copy of a repository on a server, must not hold up a commit. So Fetch and Pull received first,
took the turn, and asked the remote once more. That made two connections, and a person who signs in with a
key or a code was asked twice.

## What we did

A claim says what a turn is about. Fetch, Pull and Push now claim **the remote alone**. A commit claims the
files, so neither waits for the other, and Git's own locks keep them apart. One ordinary `git fetch` serves
a Pull. Its merge then takes the turn of the files, and refuses if the branch was changed meanwhile.

**Stop** lets a commit that waits leave the line at once.

**A quit** used to wait three seconds and leave a commit to its hook, a program Git runs. It went on with
nobody told. Now the quit ends what still runs, and allows six seconds for the clean-up.

## What it saved

One connection in place of two. Time was not measured.

## What we compared it with

Asking the remote with a dry run first. The lead had proposed it. The ordinary fetch needs no second
question, and keeps what Git does with tags and shallow copies.

## What it can miss, and when to go back

A review question led to a new gap. A fetch also removes what is gone from the remote. A deletion can rest
on just that: a commit counts as safe because a remote branch holds it. Cleanup and
[the deletion of a fix](deleting-a-fix-says-what-is-lost.md) therefore claim the remote too.

On the way we found that a fix's deletion removed Git's records without a second look, and one of them
could be the last to name a commit. Such a record now stays.

The message of a commit that a quit ends is not kept. A scheduled check that meets a busy repository asks
again without limit. No real sign-in, no old Git and no Windows was tried.

## Where the idea came from

The review of the turns.

## Commits or pull requests

`11253de326`, `79bdba06bf`, `bc44eec373`, `4cc48dc13d`, `af00f1a812`, joined in `6f746c8ed7` and `b49ba6b5ce`. That
the dry run was the lead's proposal comes from the brief of this record. Slice S36, second part.
