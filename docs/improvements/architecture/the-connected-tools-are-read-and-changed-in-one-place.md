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

Not measured in time. The first five commits add 2,944 lines and remove 921, tests and recorded answers included.

## What we compared it with

The page's own answers. Before anything moved, they were recorded for 65 shapes of the file, with 41
names and 19 changes. Rust must answer the same, except here:

- A file of a newer Atlas is called newer, and was called damaged (3 of the 65).
- Half an emoji becomes a replacement sign.
- Bytes that are no text, or a size over 1 MB, make the file damaged.

It did not wait for [the door](only-a-change-with-no-way-back-needs-the-door.md): a removed tool can be added
again.

## What it can miss, and when to go back

A security review found five faults, now repaired. Three were older than this change: consent kept for the
wrong row, a secret shown under a less usual name, and a save over a change nobody had seen.

**Three rounds of rules lost.** The screen that asks for consent must hide secrets and show what will run.
The first rule let secrets through. The second hid too much, the third the wrong part. One sentence took
their place: **nothing that is hidden can be allowed.** A value that looks like a secret is hidden whole, and
Allow waits until the person has read it.

A secret still in use could also be lost. Now one function deletes, and only what no row names. It keeps
what another allowed copy of the folder on this Mac may use.

A third look found no way around the sentence. But a long name could push what runs out of sight, and Allow
still worked. **Our tests had read whether the text was there, and not whether it could be seen.** What runs
now has a line of its own, and a check in a real browser asks where every character stands.

The page still reads two files itself, both of the scheduled checks.

## Where the idea came from

The plan's rule that [the page reads no file of a folder](one-more-file-read-is-a-few-lines.md).

## Commits or pull requests

`4716d93a52`, `8018ac64f6`, `dbae802771`, `97a69be119`, `1cdf938f38`; the five faults: `5b9219283f`, `7a5ba22c38`,
`d49abce5b4`; after them `53bddf6ea1`, `1b01b0eff3`, `1ebff5ea2f`, `d3f42974a2`,
`7eb014298a`, `1baeec8dc4`, `64973d2fa4`; not on `main` when this
was written. The recorded answers are in `src-tauri/crates/vault-records/src/fixtures/` (the
commit says 63 shapes, the file holds 65). The reviews' reports are not in the repository. Slice S30.
