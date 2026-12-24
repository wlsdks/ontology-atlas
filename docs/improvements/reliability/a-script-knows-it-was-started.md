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
written differently, the script does nothing and ends as if all were well.

Two gates passed for months without checking anything:

- **The commit hook's check of message files, on every macOS commit since 26 September 2026.** It runs
  a copy in the temporary folder, which macOS reaches through a link. Proof: in a fresh clone we
  staged a message file cut down to `{`, and the commit went through.
- **The raw-colour check, since 20 July 2026, in any folder whose name has a space.** Proof: in a
  clone in such a folder we added a raw colour. The old script printed nothing and passed; the new one
  fails. 16 other scripts compared the paths in the same way.

Two notes at the start of an agent's session, about the vault and about `main`, stayed empty when the
project folder was reached through a link. So did a script of the ontology field trial, and a second
one there has the same line. Proof: each printed its text by the real path and nothing by the link.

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

While this waited to land, `main` gained a new script with the old comparison, and another that used a
helper this had removed. Both were repaired when the two met.

## Where the idea came from

[Node's description of `import.meta.main`](https://nodejs.org/docs/latest-v24.x/api/esm.html#importmetamain).

## Commits or pull requests

`b4af52e489` and `8687306ec1`, first in pull request #5081; in #5112, not merged yet when this was written.
