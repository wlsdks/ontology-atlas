---
title: "A deleted project and a replaced text can come back"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured; the two buttons that lost a text now give it back"
---

# A deleted project and a replaced text can come back

## The problem

Two buttons lost a person's text for good. Delete on a project's page had no Undo. Restore put an older
version over lines nobody had committed.

## What we did

**Delete of a project** uses the Undo that the map and the documents page have. The notice stays when the
page is left. Undo gives back the exact bytes, and is refused if something stands at the old place.

**Restore** keeps the text it replaces, as Discard does, and offers Put back until Atlas closes. If there is
no room to keep it, Atlas asks first.

## What it saved

Not measured.

## What we compared it with

Sending both through [the door](only-a-change-with-no-way-back-needs-the-door.md). A line in a log does not
give a text back.

## What it can miss, and when to go back

The shared Undo had a fault of its own: it added an identity to the file and dropped a hidden mark at its
start. All three screens now give back what was there.

A review of Restore found that Put back was promised where it could not work. After a crash it said that
somebody had changed the file, when nobody had. A file another program wrote in that moment was replaced
without a word.

Atlas now writes the version itself, so it knows what it wrote. But the first repair asked Git after a
crash what that was. If a person had edited and staged the file meanwhile, Put back wrote over their text.
Atlas now notes a digest, a short number made from the text, before it writes. A file that does not match
is somebody's, and both texts stay.

What Put back returns is no longer staged, and the page says so. The kept text is gone when Atlas closes.

## Where the idea came from

The sorting of all commands, which found these two.

## Commits or pull requests

`94fd0e0e71`, `c56457f27c`, `448a8f33a9`, `94874bf27a`, not on `main` when this was written. The review's report is
not in the repository. Slices S37 and S36, first part.
