---
title: "The list of connected tools is read and changed in one place"
doc_type: improvement
status: current
area: architecture
date: 2026-12-24
result: "not measured in time; the page gets the list and never the text of its file, and a change keeps what it does not know"
---

# The list of connected tools is read and changed in one place

## The problem

A folder's `connectors.json` lists the tools (MCP servers) a person connected to its agents. The page
read the file's whole text and wrote it back. So a token typed into the file by hand was in the page's
memory. Every save also dropped what the page did not know: a key of another program, or a row it could
not read.

## What we did

Rust reads the file and tells the page the list. A value under a name that sounds like a secret is
dropped there: the page learns which variable holds one, never what.

One command saves, removes or switches a tool. It names the version of the file the person saw, and is
refused if the file has changed since. Unknown keys and unreadable rows stay as they were.

## What it saved

Not measured in time. The five commits add 2,944 lines and remove 921, tests and recorded answers included.

## What we compared it with

The page's own answers. Before anything moved, they were recorded for 65 shapes of the file, with 41
names and 19 changes. Rust must answer the same, except in four cases:

- A file of a newer Atlas is called newer, and was called damaged (3 of the 65).
- Half an emoji becomes a replacement sign.
- Bytes that are not valid text make the file damaged.
- So does a size over 1 MB.

Waiting for [the door](only-a-change-with-no-way-back-needs-the-door.md) was the plan. It is not needed: a
removed tool can be added again.

## What it can miss, and when to go back

A secret under a name the rule does not know is still told to the page. The rule is broad on purpose.

A token typed by hand stays in the file until its own tool is saved or removed.

A security review was running when this was written. **Its result is not known yet.**

The page still reads two files itself, both of the scheduled checks.

## Where the idea came from

The plan's rule that [the page reads no file of a folder](one-more-file-read-is-a-few-lines.md).

## Commits or pull requests

`4716d93a52`, `8018ac64f6`, `dbae802771`, `97a69be119`, `1cdf938f38`, not on `main` when this was written. The
recorded answers are in `src-tauri/crates/vault-records/src/fixtures/`; the commit that adds them says 63
shapes, and the file holds 65. Slice S30.
