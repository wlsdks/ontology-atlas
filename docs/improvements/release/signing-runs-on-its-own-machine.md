---
title: "Signing the app runs on a machine of its own"
doc_type: improvement
status: current
area: release
date: 2026-11-18
result: "a failed signing repeats about 4 minutes of work, not 25; a good release waits longer"
---

# Signing the app runs on a machine of its own

## The problem

If signing the Mac app failed, the whole job of about 25 minutes ran again. The program code of
others, which a build runs, also shared a machine with the signing keys.

## What we did

One job builds and hands over an archive with its hash. A second job on another machine checks the
hash, gets the keys and signs. The building job never sees a key.

## What it saved

In the first release with two machines, the second waited 5 m 06 s for a place and then worked 2 m
28 s.

## What we compared it with

One machine. We went back to it the same day because of that wait, and then returned to two. The
wait costs about six minutes a release, and keeping the keys away from foreign code was judged worth
more.

## What it can miss, and when to go back

The price is paid at every release, and the gain in time comes only with a failure. In time alone
one machine wins. The keys are checked on a third, quick machine at the start, so a missing one is
known after about a minute.

## Where the idea came from

The separation of building and signing that [SLSA](https://slsa.dev/spec/v1.0/requirements)
describes.

## Commits or pull requests

Commits `5668e0bd79`, `b35c438668` and `c28133cf50`.
