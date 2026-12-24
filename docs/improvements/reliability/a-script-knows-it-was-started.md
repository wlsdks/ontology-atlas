---
title: "A check that was started never passes without checking"
doc_type: improvement
status: current
area: process
date: 2026-12-24
result: "162 scripts ask Node whether they were started; before, a path through a link or with a space made them pass unread"
---

# A check that was started never passes without checking

## The problem

Our scripts can be started or imported, so each asks which of the two happened. 162 of them compared
their own path with the path on the command line, in more than ten spellings. When the two paths are
written differently, the script does nothing and ends as if all were well. That happened in these
places, each shown with a planted fault or an empty answer:

- The commit hook checks a copy of the message files in the temporary folder, which macOS reaches
  through a link. A broken message file was committed.
- The two notes at the start of an agent's session, about the vault and about `main`, stayed empty
  when the project folder was reached through a link.
- Two scripts of the ontology field trial did nothing when the trial was started through a link.
- 17 scripts, among them the raw-colour check, did nothing in a folder whose name has a space.

## What we did

- Every script asks Node itself, with `import.meta.main`. ESLint refuses the old comparison.
- Node knows this answer from version 24.2. On an older one every script would do nothing, so pnpm and
  the commit and push hooks now refuse an older Node.
- The MCP launcher keeps its own comparison by real path, because people start it with their own Node.

## What it saved

About 110 lines, and the helpers that worked around the fault. Time was not measured.

## What we compared it with

Comparing real paths in each script: right too, but every new script has to remember it.

## What it can miss, and when to go back

Node 24 still marks `import.meta.main` as early development. Go back to real paths if Node drops it. A
script that someone starts directly with an old Node, not through pnpm or a hook, still does nothing.

## Where the idea came from

[Node's description of `import.meta.main`](https://nodejs.org/docs/latest-v24.x/api/esm.html#importmetamain).

## Commits or pull requests

The commits of branch `fix/scripts-know-they-were-started`.
