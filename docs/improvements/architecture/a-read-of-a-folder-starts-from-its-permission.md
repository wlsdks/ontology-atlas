---
title: "A read of a person's folder starts from its permission"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "65 names were taken from inside the module, now none (36 at its top); no time measured"
---

# A read of a person's folder starts from its permission

## The problem

Atlas may read only the folders a person allowed. The part that knows them, `vault`, was open: other parts
took what they liked from 14 of its inner modules. One reader took any path and asked for no permission,
and seven callers outside used it. Each had to remember to ask first.

## What we did

`vault` and `open_vault`, which holds the open folder in memory, now have one front door each, as
[Git](the-app-asks-git-in-one-place.md) and [the part that talks to models](a-text-leaves-only-with-its-line-in-the-log.md)
have. The check of a permission answers with a value, and a file is read from that value. Without the
check there is nothing to read from. What grants a folder is not on the door.

## What it saved

Others used 65 names of `vault`, all from inside. The top has 36, and 12 more for tests. No time was
measured.

## What we compared it with

One door for both. Git's module stands between the two, so one module would have tied again
[the circle](no-module-of-the-app-reaches-itself.md) that was just untied.

## What it can miss, and when to go back

The door was written down as finished, and then more was found:

- A module could take the door under another name, and the rule did not see it.
- A folder is known by its real path. When a link took its place, an open window read the other folder.
  Now that is noticed.
- A path was checked and the file opened by name afterwards. In between, the path could change. The
  check now opens the file itself.
- Four places looked at the disk before they asked for permission. On a network path, looking alone can
  sign the person in to another computer.

Still open: a folder replaced while it is being listed can be read until that listing ends. And code
can still open a path it put together itself; a later rule is to end that, one part at a time.

## Where the idea came from

The slice before it, for Git and for models.

## Commits or pull requests

`4b73f45617`, `07eb75ad01`, `ed042239b3`, `ebb5dc0240`, `d488f262a2`, `8b12f5a5aa`, `e07018d1a7`,
`3784e6295c`, `4c9e01cf7f`, not on `main` when this was written. Figures: `docs/architecture/migration.md`,
"Revisions". Slice S33, part 3.
